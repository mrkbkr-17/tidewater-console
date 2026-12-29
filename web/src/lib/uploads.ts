import { useSyncExternalStore } from "react";
import { ApiError, postJson, putPiece } from "@/lib/api";
import { holdsWork, whileSending } from "@/lib/drafts";
import { filesApi, type FilesUpload } from "@/lib/plugins";

// Uploads from a tool's files page (contract section 4, "Files"): start, the pieces one after the other, finish. They are kept
// here and not on the page, so opening another folder or closing the card does not stop them; closing the tab does, and the
// browser asks first. One file at a time, in the order they were picked.

// When a piece does not get through after its retries ("cut"), or the AWS sign-in ends ("held"), what arrived is kept while the tab is
// open: Carry on, or the same sign-in again, sends the rest.

/** Where one file stands. "asking": the name is there already. "cut": the connection broke. "held": it waits for a new AWS sign-in. */
export type UploadState = "waiting" | "sending" | "asking" | "done" | "skipped" | "stopped" | "failed" | "cut" | "held";
export interface UploadChoice { key: string; label: string; what?: string }
/** One file as the page shows it. */
export interface Upload {
  id: number; plugin: string; bucket: string; name: string; size: number; state: UploadState;
  /** Bytes that have arrived. */
  sent: number; message?: string; choices?: UploadChoice[];
  /** Its folder ("" for the bucket itself). */
  prefix: string;
  /** Larger than an upload can be: sending it again changes nothing. */
  big?: boolean;
  /** A piece did not get through and is being sent again. */
  again?: boolean;
}
interface Job extends Upload {
  file: File; key: string; region?: string; calls: FilesUpload; done: () => void; stop: AbortController;
  /** What S3 calls this upload once it has started; its pieces are cleared when it does not end well. */
  begun?: Begun; /** Whose AWS sign-in, and which role, it began with. */ as?: string; ifExists?: "replace" | "keep-both"; replace?: boolean;
  /** How often it began again because S3 no longer had it. */ restarts?: number;
}
interface Begun { upload: string; key: string; part_bytes: number; parts: number; replace: boolean; /** The pieces that arrived, by their numbers. */ here: Set<number>; /** It broke off or waited: S3 is asked first which pieces it has. */ asks?: boolean }
interface Answer { status?: string; message?: string; choices?: UploadChoice[]; upload?: string; key?: string; part_bytes?: number; parts?: number; replace?: boolean; /** To an upload that carries on: the pieces S3 has whole. */ sent?: number[] }

/** The largest piece the console passes on (tidewater_console/limits.py, MAX_PIECE). */
export const PIECE_MAX = 8 * 1024 * 1024;
/** A piece that did not get through is sent again after these waits. */
export const AGAIN_MS = [1_000, 3_000, 8_000];
/** An upload S3 no longer has begins again this often at most: each time starts a new one there, and a tool that always says so would be asked for ever. */
const RESTARTS_MAX = 3;
const UNREADABLE = "The tool sent an answer this page cannot read, so the file was not sent.";
const tooLarge = (size: number, most: number) => `This file is ${sizeWords(size)}. An upload here can be at most ${sizeWords(most)}. For a larger file, open “Use commands instead” at the bottom of this page.`;
/** Said when an upload waited for a sign-in and another person or role came. */
export const OTHER_ROLE = "You signed in to AWS another way, so this upload has to start again.";
/** The console's one word for "the AWS sign-in is over" (plugins/client.py, AWS_SIGN_IN). */
const SIGN_IN_OVER = "aws-sign-in";
const CHOICES = ["replace", "keep-both", "skip"];

const UNITS = ["bytes", "KB", "MB", "GB"];
/** "25 MB", "1.5 KB", "1 byte": in steps of 1,024, as S3 counts. */
export function sizeWords(bytes: number): string {
  let n = bytes, u = 0;
  while (n >= 1024 && u < UNITS.length - 1) { n /= 1024; u++; }
  return `${n.toLocaleString("en-US", { maximumFractionDigits: u && n < 10 ? 1 : 0 })} ${u ? UNITS[u] : n === 1 ? "byte" : "bytes"}`;
}

let jobs: Job[] = [];
let shown: Upload[] = [];
let working = false;
let next = 1;
const watchers = new Set<() => void>();
const tell = () => { shown = jobs.map(({ id, plugin, bucket, prefix, name, size, state, sent, message, choices, big, again }) => ({ id, plugin, bucket, prefix, name, size, state, sent, message, choices, big, again })); watchers.forEach((w) => w()); };
const set = (j: Job, to: Partial<Job>) => { Object.assign(j, to); tell(); };

/** Every upload of this tab, kept up while they go on. */
export const useUploads = (): Upload[] => useSyncExternalStore((w) => { watchers.add(w); return () => { watchers.delete(w); }; }, () => shown);

/** Puts files in line and starts when nothing else is being sent. `done` is called when one ends, so that the list is read again. */
export function addUploads(files: File[], to: { plugin: string; bucket: string; prefix: string; region?: string; calls: FilesUpload; as?: string; done: () => void }): void {
  for (const file of files) {
    const big = file.size > to.calls.max_bytes;
    jobs.push({ id: next++, plugin: to.plugin, bucket: to.bucket, region: to.region, calls: to.calls, as: to.as, done: to.done, file, name: file.name, prefix: to.prefix, big,
      key: to.prefix + file.name, size: file.size, sent: 0, state: big ? "failed" : "waiting", stop: new AbortController(),
      message: big ? tooLarge(file.size, to.calls.max_bytes) : undefined });
  }
  tell();
  void work();
}

// One that failed or was stopped can be sent again: its file is only here.
holdsWork(() => jobs.some((j) => j.state !== "done" && j.state !== "skipped"));

const find = (id: number) => jobs.find((j) => j.id === id);
/** Takes the ones that are over off the list. */
export function clearUploads(plugin: string, bucket: string): void {
  jobs = jobs.filter((j) => j.plugin !== plugin || j.bucket !== bucket || UNDER_WAY.includes(j.state));
  tell();
}
/** Not over: on its way, or waiting for the person. */
const UNDER_WAY: UploadState[] = ["waiting", "sending", "asking", "cut", "held"];
/** Whether an upload is not over yet. */
export const underWay = (u: Upload) => UNDER_WAY.includes(u.state);
/** Whether it waits for the person. */
export const needsYou = (u: Upload) => ["asking", "cut", "held"].includes(u.state);
/** After a break: the pieces that arrived stay, and the rest is sent. */
export function carryOnUpload(id: number): void {
  const j = find(id);
  if (!j || j.state !== "cut") return;
  set(j, { state: "waiting", message: undefined });
  void work();
}
/** The AWS sign-in is over: an upload that had broken off waits for the next one too. */
export function holdUploads(plugin: string): void {
  jobs.filter((j) => j.plugin === plugin && j.state === "cut").forEach((j) => set(j, { state: "held", message: undefined }));
}
/** Somebody is signed in to AWS again: the uploads that waited for it go on, when it is the same person with the same role. */
export function goOnAs(plugin: string, as: string | undefined): void {
  for (const j of jobs.filter((x) => x.plugin === plugin && x.state === "held")) {
    if (j.as === as) set(j, { state: "waiting", message: undefined });
    else {
      void drop(j);
      set(j, { state: "failed", message: OTHER_ROLE, as });
    }
  }
  void work();
}
/** Stops one upload; what arrived of it is cleared at S3. */
export function stopUpload(id: number): void {
  const j = find(id);
  if (!j || !["waiting", "sending", "cut", "held"].includes(j.state)) return;
  j.stop.abort();
  if (j.state === "sending") return;   // it ends by itself, and clears its pieces
  void drop(j);
  set(j, { state: "stopped", message: undefined });
}
/** Stops every upload of this tool and waits until their pieces are cleared: for Sign out of AWS. */
export async function stopAllUploads(plugin: string): Promise<void> {
  const mine = jobs.filter((j) => j.plugin === plugin);
  mine.filter((j) => j.state === "sending" || (j.state === "waiting" && !j.begun)).forEach((j) => stopUpload(j.id));
  // All of them first: while one is cleared, the next in line would be sent.
  const waiting = mine.filter((j) => underWay(j) && j.state !== "sending");
  waiting.forEach((j) => set(j, { state: "stopped", choices: undefined, message: undefined }));
  for (const j of waiting) await drop(j);
  while (mine.some((j) => j.state === "sending")) {
    await new Promise<void>((go) => { const w = () => { watchers.delete(w); go(); }; watchers.add(w); });
  }
}
/** Sends one that failed or was stopped again, from the start. */
export function tryUploadAgain(id: number): void {
  const j = find(id);
  if (!j || (j.state !== "failed" && j.state !== "stopped") || j.size > j.calls.max_bytes) return;
  set(j, { state: "waiting", sent: 0, message: undefined, begun: undefined, replace: undefined, restarts: undefined, stop: new AbortController() });
  void work();
}
/** Replace, Keep both or Skip, for a name that is there already. */
export function answerUpload(id: number, choice: string): void {
  const j = find(id);
  if (!j || j.state !== "asking") return;
  if (choice === "skip") {
    void drop(j);
    set(j, { state: "skipped", choices: undefined, message: undefined });
    return;
  }
  // Asked at the end, with every piece there: Replace only finishes it. Else it starts, with the answer.
  if (j.begun) j.replace = true;
  else j.ifExists = choice === "replace" ? "replace" : "keep-both";
  set(j, { state: "waiting", choices: undefined, message: undefined });
  void work();
}
/** Tests only: nothing on its way, nothing listed. */
export function forgetUploads(): void { jobs.forEach((j) => j.stop.abort()); jobs = []; working = false; tell(); }

async function work(): Promise<void> {
  if (working) return;
  working = true;
  try {
    for (let j; (j = jobs.find((x) => x.state === "waiting"));) {
      set(j, { state: "sending" });
      await whileSending(send(j)).catch(() => undefined);
    }
  } finally { working = false; }
}

class Stopped extends Error {}

async function send(j: Job): Promise<void> {
  const api = (address: string) => {
    const url = filesApi(j.plugin, address);
    if (!url) throw new ApiError(502, UNREADABLE);
    return url;
  };
  const here = { bucket: j.bucket, ...(j.region ? { region: j.region } : {}) };
  let finishing = false;
  try {
    if (!j.begun) {
      set(j, { sent: 0 });
      const a = await postJson<Answer>(api(j.calls.start), { ...here, key: j.key, size: j.size,
        ...(j.file.type ? { content_type: j.file.type } : {}), ...(j.ifExists ? { if_exists: j.ifExists } : {}) });
      if (a.status === "done") return over(j, a);
      if (a.status === "exists") {
        if (j.stop.signal.aborted) throw new Stopped();
        return ask(j, a);
      }
      const step = a.part_bytes;
      if (a.status !== "started" || typeof a.upload !== "string") throw new ApiError(502, UNREADABLE);
      j.begun = { upload: a.upload, key: typeof a.key === "string" ? a.key : j.key, part_bytes: step ?? 0, parts: a.parts ?? 0, replace: a.replace === true, here: new Set() };
      if (!Number.isInteger(step) || step! < 1 || step! > PIECE_MAX || a.parts !== Math.ceil(j.size / step!)) throw new ApiError(502, UNREADABLE);
    }
    const u = j.begun, part = api(j.calls.part);
    const arrived = () => set(j, { sent: [...u.here].reduce((n, p) => n + Math.min(u.part_bytes, j.size - (p - 1) * u.part_bytes), 0), again: undefined });
    if (u.asks) {
      const a = await postJson<Answer>(api(j.calls.start), { ...here, key: u.key, size: j.size, upload: u.upload, replace: j.replace ?? u.replace });
      if (a.status !== "started" || a.upload !== u.upload || !Array.isArray(a.sent)) throw new ApiError(502, UNREADABLE);
      u.here = new Set(a.sent.filter((p) => Number.isInteger(p) && p >= 1 && p <= u.parts));
      u.asks = undefined;
      arrived();
    }
    for (let p = 1; p <= u.parts; p++) {
      if (u.here.has(p)) continue;
      await sendPiece(j, `${part}?${new URLSearchParams({ ...here, key: u.key, upload: u.upload, part: String(p) })}`, j.file.slice((p - 1) * u.part_bytes, p * u.part_bytes));
      u.here.add(p);
      arrived();
    }
    if (j.stop.signal.aborted) throw new Stopped();
    finishing = true;
    const b = j.begun;
    const a = await postJson<Answer>(api(j.calls.finish), { ...here, key: b.key, upload: b.upload, size: j.size, replace: j.replace ?? b.replace });
    if (a.status === "exists") return ask(j, a);
    if (a.status !== "done") throw new ApiError(502, "The tool sent an answer this page cannot read. Look at the list of files before you send it again.");
    over(j, a);
  } catch (e) {
    const stopped = j.stop.signal.aborted && !finishing;
    j.again = undefined;
    if (!stopped && e instanceof ApiError && e.why === "upload-gone" && j.begun && (j.restarts ?? 0) < RESTARTS_MAX) {   // S3 cleared it meanwhile: from the start
      j.begun = undefined;
      return set(j, { state: "waiting", sent: 0, restarts: (j.restarts ?? 0) + 1 });
    }
    if (j.begun) j.begun.asks = true;
    if (!stopped && e instanceof ApiError && e.status === 403 && e.why === SIGN_IN_OVER) {   // refused, so nothing was done: all of it waits
      set(j, { state: "held", message: undefined });
      jobs.filter((x) => x.plugin === j.plugin && x.state === "waiting").forEach((x) => set(x, { state: "held" }));
      return j.done();
    }
    if (!stopped && !finishing && j.begun && broke(e)) return set(j, { state: "cut", message: undefined });
    // A finish whose answer never came may have saved the file: its pieces are left alone then.
    if (!finishing || (e instanceof ApiError && e.status >= 400 && e.status < 500)) await drop(j);
    if (stopped) set(j, { state: "stopped", message: undefined });
    else set(j, { state: "failed", message: e instanceof ApiError ? e.message : "The browser could not read this file. It may have been moved or changed; pick it again." });
    // Refused: the AWS sign-in may have ended, and the page, read again, then says so.
    if (finishing || (e instanceof ApiError && e.status === 403)) j.done();
  }
}

/** No answer, busy, or the tool's side failed. A refusal is final. */
const broke = (e: unknown) => e instanceof ApiError && e.message !== UNREADABLE && (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500);

async function sendPiece(j: Job, url: string, piece: Blob): Promise<void> {
  const sum = await checksum(piece);
  for (let n = 0; ; n++) {
    if (j.stop.signal.aborted) throw new Stopped();
    try {
      const a = await putPiece<Answer>(url, piece, sum, j.stop.signal);
      if (a.status !== "sent") throw new ApiError(422, UNREADABLE);
      return;
    } catch (e) {
      if (j.stop.signal.aborted || !broke(e) || n >= AGAIN_MS.length) throw e;
      if ((e as ApiError).status !== 429) set(j, { again: true });
      await new Promise<void>((go) => {
        const timer = setTimeout(go, AGAIN_MS[n]);
        j.stop.signal.addEventListener("abort", () => { clearTimeout(timer); go(); }, { once: true });
      });
    }
  }
}

/** The piece's SHA-256, for the tool to compare; none on a console opened by plain http, where browsers offer no way to make one. */
async function checksum(piece: Blob): Promise<string | undefined> {
  const bytes = await piece.arrayBuffer(); // also finds out here that the file can no longer be read
  if (!globalThis.crypto?.subtle) return undefined;
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return btoa(String.fromCharCode(...sum));
}

function ask(j: Job, a: Answer): void {
  const choices = (Array.isArray(a.choices) ? a.choices : []).filter((c) => c && CHOICES.includes(c.key) && typeof c.label === "string" && !(j.begun && c.key === "keep-both"));
  set(j, { state: "asking", message: typeof a.message === "string" ? a.message : "A file with this name is already here.",
    choices: choices.length ? choices.map(({ key, label, what }) => ({ key, label, what: typeof what === "string" ? what : undefined })) : [{ key: "skip", label: "Skip" }] });
}
function over(j: Job, a: Answer): void {
  // Keep both saved it under another name: say which.
  const name = typeof a.key === "string" ? a.key.slice(a.key.lastIndexOf("/") + 1) : j.name;
  set(j, { state: "done", sent: j.size, begun: undefined, message: name !== j.name ? `Uploaded as ${name}` : undefined });
  j.done();
}
/** Clears the pieces that arrived, so none are left to pay for. What cannot be cleared the bucket's own rule clears later. */
async function drop(j: Job): Promise<void> {
  const b = j.begun, url = filesApi(j.plugin, j.calls.stop);
  j.begun = undefined;
  if (b && url) await postJson(url, { bucket: j.bucket, ...(j.region ? { region: j.region } : {}), key: b.key, upload: b.upload }).catch(() => undefined);
}
