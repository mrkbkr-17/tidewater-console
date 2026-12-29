import { useQueryClient } from "@tanstack/react-query";
import { Download, File as FileIcon, Folder, HardDrive, Upload as UploadIcon } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { ChangeRole, FilesSignIn, Mono } from "@/components/blocks/files-sign-in";
import { NoData } from "@/components/blocks/no-data";
import { Problem } from "@/components/blocks/page-head";
import { LeftOut, TooLong } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { CopyBox } from "@/components/ui/copy-box";
import { Folded } from "@/components/ui/folded";
import { SubHead } from "@/components/ui/heading";
import { StatusPill } from "@/components/ui/status-pill";
import { Time } from "@/components/ui/time";
import { ApiError, postJson } from "@/lib/api";
import { useAwsSignIn } from "@/lib/aws-sign-in";
import { nowhere } from "@/lib/focus";
import { day, toMs } from "@/lib/format";
import { filesApi, linkUrl, type PageDoc, type PageRow } from "@/lib/plugins";
import { addUploads, answerUpload, carryOnUpload, clearUploads, goOnAs, holdUploads, sizeWords, stopUpload, tryUploadAgain, underWay, useUploads, type Upload } from "@/lib/uploads";
import { cn } from "@/lib/utils";

// The page kind "files" (contract section 4, "Files"; first user: Tidewater S3's Files card): a folder, with Upload, and
// Download on each file. The uploads themselves are lib/uploads.ts: they go on when
// the card is closed. Whose AWS sign-in is used is lib/aws-sign-in.ts.

export { sizeWords };
/** From here on the page says that it can take hours. */
const LARGE = 5 * 1024 ** 3;

/** Opens the link the tool signed. It says "save this file", so the browser saves it and the console stays where it is; a new window
 *  so that an answer that is no file (a link that ran out) does not take the console's place. */
function saveFrom(url: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  document.body.append(a);
  a.click();
  a.remove();
}

/** The same page at another folder: its address with `prefix` changed, from the folder's first page (contract section 4, "Files"). */
export function folderAt(source: string, prefix: string): string {
  const [path, query] = source.split("?");
  const q = new URLSearchParams(query);
  ["after", "q"].forEach((k) => q.delete(k));
  q.set("prefix", prefix);
  return `${path}?${q}`;
}
const today = (at: string) => day(toMs(at)) === day(Date.now());

/** A folder in a bucket, on the person's own AWS sign-in: open, download, upload. Without a sign-in it asks for one. */
export function FilesView({ doc, plugin, source, open, reading, back: way }: {
  doc: PageDoc; plugin: string;
  /** The address this folder was read from. */
  source: string;
  /** Shows another folder in place of this one. */
  open: (source: string) => void;
  /** Another folder is being read; this one is still shown. */
  reading?: boolean;
  /** The way out of a bucket that did not open. */
  back?: ReactNode;
}) {
  const qc = useQueryClient();
  const uploads = useUploads().filter((u) => u.plugin === plugin && u.bucket === doc.bucket);
  const picker = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const [folders, setFolders] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const [said, setSaid] = useState<{ error?: unknown; line?: string } | null>(null);
  const [words, setWords] = useState("");
  const [drive, setDrive] = useState(false);
  const signIn = useAwsSignIn(doc, plugin);
  const [leaving, setLeaving] = useState(false);
  const [changing, setChanging] = useState(false);
  const changed = useCallback(() => setChanging(false), []);
  const signedOut = doc.sign_in?.state === "needed";
  const as = doc.sign_in?.state === "signed-in" ? `${signIn.words} ${signIn.role ?? ""}` : undefined;
  useEffect(() => { if (as) goOnAs(plugin, as); }, [as, plugin]);
  useEffect(() => { if (signedOut) holdUploads(plugin); }, [signedOut, plugin]);
  useEffect(() => { if (signedOut) setChanging(false); }, [signedOut]);   // the sign-in ended meanwhile: there is no role to change
  const leave = async () => {
    if (leaving) return;
    setLeaving(true);
    setSaid(null);
    try { await signIn.signOut?.(); } catch (e) { setSaid({ error: e }); } finally { setLeaving(false); }
  };
  const readOnly = !!doc.upload && !doc.upload.on;
  const up = doc.upload, on = !!up?.on && !!doc.bucket && !reading;
  // The line above the list leads up, so the tool's own row for that is left out where the line is drawn.
  const rows = (doc.rows || []).filter((r) => !(doc.bucket && r.key === ".."));
  const inFolder = (r: PageRow) => !!r.file || (!!r.open && r.key.endsWith("/"));
  const things = rows.filter(inFolder), ways = rows.filter((r) => !inFolder(r));   // ways: First page, Next page
  const wanted = words.trim().toLowerCase();
  const found = things.filter((r) => r.title.toLowerCase().includes(wanted));
  const dated = things.some((r) => r.changed);
  const path = doc.prefix ? doc.prefix.replace(/\/$/, "").split("/") : [];
  const here = doc.prefix || "this bucket";
  const asking = uploads.filter((u) => u.state === "asking"), listed = uploads.filter((u) => u.state !== "asking");

  // The pressed folder is gone from the screen: the keyboard goes on from the top of the new one.
  const was = useRef(doc.prefix);
  useEffect(() => {
    if (was.current === doc.prefix) return;
    was.current = doc.prefix;
    setSaid(null);
    setWords("");
    if (nowhere()) top.current?.focus();
  }, [doc.prefix]);

  const back = useRef(false);
  useEffect(() => {   // the pressed button is gone from the screen
    if (back.current !== drive && nowhere()) top.current?.focus();
    back.current = drive;
  }, [drive]);

  const send = (files: File[]) => {
    if (!on || !up || !files.length) return;
    addUploads(files, { plugin, bucket: doc.bucket!, prefix: doc.prefix || "", region: doc.region, calls: up, as,
      done: () => void qc.invalidateQueries({ queryKey: ["plugins", plugin, "page"] }) });
  };
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  const drop = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();   // else the browser opens the file in place of the console
    setOver(false);
    const items = Array.from(e.dataTransfer.items || []);
    const isFolder = items.map((i) => !!i.webkitGetAsEntry?.()?.isDirectory);
    setFolders(isFolder.some(Boolean));
    send(Array.from(e.dataTransfer.files).filter((_, i) => !isFolder[i]));
  };
  const download = async (r: PageRow) => {
    const url = doc.download && filesApi(plugin, doc.download.address);
    if (!url || asked) return;
    setAsked(r.key);
    setSaid(null);
    try {
      const a = await postJson<{ status?: string; url?: unknown; message?: unknown }>(url, { bucket: doc.bucket, key: r.key, ...(doc.region ? { region: doc.region } : {}) });
      const link = a.status === "ready" && typeof a.url === "string" && a.url.startsWith("https://") ? linkUrl(a.url) : null;
      if (link) saveFrom(link);
      else if (a.status !== "ready" && typeof a.message === "string") setSaid({ line: a.message });
      else throw new ApiError(502, "The tool sent a download link the console cannot open.");
    } catch (e) {
      setSaid({ error: e });
      // Refused: the AWS sign-in may have ended, and the page, read again, then asks for it.
      if (e instanceof ApiError && e.status === 403) void qc.invalidateQueries({ queryKey: ["plugins", plugin, "page"] });
    } finally {
      setAsked(null);
    }
  };

  if (drive && doc.drive) return (
    <div ref={top} tabIndex={-1} aria-label={doc.drive.label} role="group" className={cn(WIDTH, "flex flex-col gap-3.5 outline-none")} data-testid="files-drive">
      <SubHead className="text-[17px] font-semibold">Use this bucket like a folder on your computer</SubHead>
      <div className="rounded-tile border border-line p-[22px]">
        <StatusPill tone="warn">Not out yet</StatusPill>
        {doc.drive.line && <p className="mb-3.5 mt-2.5 text-muted">{doc.drive.line}</p>}
        <Button variant="primary" onClick={() => setDrive(false)}>Back to files</Button>
      </div>
    </div>
  );
  const commands = !!doc.commands?.facts.length && <Folded look="box" title={doc.commands.label}>
    {doc.commands.facts.map((f, i) => (
      <div key={i} className="flex flex-col gap-1.5">
        <p className="text-caption text-muted">{f.label}</p>
        <CopyBox text={String(f.value ?? "")} label={f.label} wrap />
        {f.details && <p className="text-caption text-muted">{f.details}</p>}
      </div>
    ))}
  </Folded>;
  if (doc.sign_in?.state === "needed") return <FilesSignIn doc={doc} plugin={plugin} openDrive={doc.drive && (() => setDrive(true))} commands={commands} />;
  if (changing) return <ChangeRole doc={doc} plugin={plugin} role={signIn.role || ""} done={changed} />;
  const who = (signIn.words || doc.example || (up && !up.on)) && (
    <div className="flex flex-wrap items-center gap-2.5">
      {signIn.words && <StatusPill tone="ok">{signIn.words}</StatusPill>}
      {signIn.role && <span>Role: <Mono>{signIn.role}</Mono></span>}
      {signIn.canChange && <button type="button" disabled={leaving} onClick={() => setChanging(true)} className={LINK}>Change role</button>}
      {readOnly && !signIn.role && <StatusPill tone="warn">{up?.reason === "folder" ? "You can read, not add here" : "You can read, not add"}</StatusPill>}
      {doc.example && <StatusPill tone="muted">Example data</StatusPill>}
      {signIn.signOut && <button type="button" disabled={leaving} onClick={() => void leave()} className={cn(LINK, "ms-auto")}>Sign out of AWS</button>}
    </div>
  );
  if (doc.closed) return (
    <div ref={top} tabIndex={-1} aria-label={doc.title} role="group" className={cn(WIDTH, "flex flex-col gap-3 outline-none")} data-testid="files-closed">
      {who}
      {said && <Problem error={said.error} />}
      <div className="rounded-card border border-line bg-panel px-5 py-10 text-center">
        <SubHead className="text-[17px] font-semibold">{doc.closed.title}</SubHead>
        {doc.closed.line && <p className="mx-auto mt-2 max-w-[460px] break-words text-muted">{doc.closed.line}</p>}
        {doc.closed.folder && doc.closed.label && <Button variant="primary" className="mt-3.5" onClick={() => open(folderAt(source, doc.closed!.folder!))}>{doc.closed.label}</Button>}
        {!doc.closed.folder && way && <div className="mt-3.5 flex justify-center">{way}</div>}
      </div>
    </div>
  );
  return (
    <div ref={top} tabIndex={-1} aria-label={doc.title} role="group" className={cn(WIDTH, "flex flex-col gap-3 outline-none")} data-testid="files"
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = on ? "copy" : "none"; setOver(on); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={drop}>
      {who}
      <TooLong doc={doc} />
      <LeftOut doc={doc} />
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {doc.bucket && (
          <nav aria-label="Folder" className="min-w-0 text-[14px] [overflow-wrap:anywhere]">
            {[doc.bucket, ...path].map((name, i) => (
              <Fragment key={i}>
                {i > 0 && <span className="text-muted" aria-hidden> / </span>}
                {i === path.length ? <b className="font-semibold" aria-current="page">{name || "(no name)"}</b>
                  : <button type="button" disabled={reading} className={cn(LINK, "text-start text-[14px] [overflow-wrap:anywhere]")}
                      onClick={() => open(folderAt(source, path.slice(0, i).map((p) => `${p}/`).join("")))}>{name || "(no name)"}</button>}
              </Fragment>
            ))}
          </nav>
        )}
        <div className="flex flex-wrap gap-2.5 max-sm:w-full max-sm:[&>button]:flex-auto sm:ms-auto">
          {doc.drive && <Button onClick={() => setDrive(true)}><HardDrive aria-hidden />{doc.drive.label}</Button>}
          {up && <Button variant="primary" disabled={!on} onClick={() => picker.current?.click()}><UploadIcon aria-hidden />{up.label}</Button>}
          {up && <input ref={picker} type="file" multiple hidden aria-label={up.label} onChange={(e) => { setFolders(false); send(Array.from(e.target.files || [])); e.target.value = ""; }} />}
        </div>
      </div>
      {up && !up.on && up.line && <p className="break-words text-muted">{up.line}</p>}
      {readOnly && up?.reason === "folder" && !!up.folders?.length && (
        <div className="flex flex-wrap gap-2">{up.folders.map((f) => <Button key={f} size="sm" onClick={() => open(folderAt(source, f))}>Open {f}</Button>)}</div>
      )}
      {/* Only where the tool says it is this sign-in's AWS access, and there is another role to change to. */}
      {readOnly && up?.reason === "aws-access" && signIn.canChange && <p className="text-muted">If you have a role that can, press <b className="font-semibold">Change role</b>.</p>}
      {up?.on && (
        <div data-testid="drop" className={cn("break-words rounded-tile border-[1.5px] border-dashed p-3.5 text-center [@media(pointer:coarse)]:hidden",
          over ? "border-accent bg-accent-soft text-accent" : "border-line text-muted")}>
          Or drop files here to add them to <b className="font-semibold">{here}</b>
        </div>
      )}
      {folders && <Problem tone="warn" error={new Error("Folders were left out: only files can be uploaded here.")} />}
      {asking.map((u) => <Asking key={u.id} u={u} />)}
      {listed.length > 0 && <Uploads list={listed} waiting={asking.length} clear={() => clearUploads(plugin, doc.bucket!)} />}
      {!!said?.error && <Problem error={said.error} />}
      <div role="status" className="empty:hidden">{said?.line && <p className="rounded-tile border border-line bg-panel-2/60 px-3 py-2 text-caption">{said.line}</p>}</div>
      <section aria-label="Files" aria-busy={reading || undefined} className="flex flex-col gap-2.5">
        {things.length > 0 && (
          <input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder={`Find in ${here}`} aria-label={`Find in ${here}`}
            data-own-escape={words ? "" : undefined} onKeyDown={(e) => { if (e.key === "Escape" && words) { e.preventDefault(); e.stopPropagation(); setWords(""); } }}
            className="h-[38px] w-full rounded-control border border-line bg-panel-2/50 px-3 text-[13.5px] outline-none placeholder:text-muted focus:border-accent focus:ring-1 focus:ring-accent [@media(pointer:coarse)]:h-[44px] [@media(pointer:coarse)]:text-[16px]" />
        )}
        {/* The tool's own count is only needed where a folder does not fit on one page. */}
        <p className={cn("break-words text-caption text-muted", !reading && !ways.length && "sr-only")} aria-live="polite">
          {reading ? "Opening the folder…" : wanted ? `${found.length} of ${things.length} on this page` : doc.line}
        </p>
        {(found.length > 0 || ways.length > 0) && (
          <div className="overflow-hidden rounded-tile border border-line">
            {found.length > 0 && (
              <div aria-hidden className={cn(GRID, dated && DATED, "border-b border-line bg-panel-2/50 py-[7px] text-caption text-muted max-sm:hidden")}>
                <span /><span>Name</span><span>Size</span>{dated && <span>Changed</span>}<span />
              </div>
            )}
            <ul aria-label={doc.title} className="divide-y divide-line">
              {[...found, ...ways].map((r) => <Row key={r.key} r={r} open={open} reading={reading} dated={dated}
                download={r.file && doc.download ? { label: doc.download.label, press: () => void download(r), asking: asked === r.key, held: !!asked } : undefined} />)}
            </ul>
          </div>
        )}
        {things.length > 0 && !found.length && <NoData box why="No names on this page match." next="Try fewer letters." />}
        {!things.length && !reading && <NoData box said={doc.empty} why="Nothing is in this folder yet." next={on ? "Upload a file to start." : "Nothing to do here."} />}
      </section>
      {commands}
      {(typeof doc.note === "string" || doc.not_yet) && <div className="flex flex-col gap-1 text-caption text-muted">{typeof doc.note === "string" && <p>{doc.note}</p>}{doc.not_yet && <p>{doc.not_yet}</p>}</div>}
    </div>
  );
}

const LINK = "touch-44 text-[13px] font-medium text-accent hover:underline disabled:text-muted disabled:no-underline";
/** Read by the pop-up card (components/ui/sheet.tsx): this page is drawn 860 px wide. */
const WIDTH = "files-wide";
const GRID = "grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-x-3 px-3.5 sm:grid-cols-[18px_minmax(0,1fr)_80px_116px]";
const DATED = "sm:grid-cols-[18px_minmax(0,1fr)_80px_110px_116px]";

/** One file or folder; a file with its download button. */
function Row({ r, open, reading, dated, download }: { r: PageRow; open: (source: string) => void; reading?: boolean; dated: boolean;
  download?: { label: string; press: () => void; asking: boolean; held: boolean } }) {
  const Icon = r.file ? FileIcon : Folder;
  return (
    <li className={cn(GRID, dated && DATED, "min-h-[51px] py-2")}>
      {r.file || r.key.endsWith("/") ? <Icon className="size-4 shrink-0 text-muted" aria-hidden /> : <span />}
      <div className="min-w-0">
        {r.open ? <button type="button" disabled={reading} onClick={() => open(r.open!)} className="touch-44 text-start font-medium [overflow-wrap:anywhere] hover:text-accent">{r.title}</button>
          : <p className="font-medium [overflow-wrap:anywhere]">{r.title}</p>}
        {r.file && <p className="font-mono text-[12.5px] text-muted sm:hidden">{r.status}</p>}
        {r.file && r.details && <p className="break-words text-caption text-muted">{r.details}</p>}
      </div>
      <span className="font-mono text-[12.5px] max-sm:hidden">{r.file && r.status}</span>
      {dated && <span className="text-muted max-sm:hidden">{r.changed && (today(r.changed) ? "Today" : <Time at={r.changed} look="day" />)}</span>}
      {download ? (
        <Button className="justify-self-end" aria-label={`${download.label} ${r.title}`} aria-busy={download.asking || undefined} aria-disabled={download.held || undefined} onClick={download.press}>
          <Download aria-hidden />{download.asking ? "Asking…" : download.label}
        </Button>
      ) : <span />}
    </li>
  );
}

/** A name that is there already: what replacing it does, and the three answers. */
function Asking({ u }: { u: Upload }) {
  const what = u.choices?.find((c) => c.key === "replace")?.what;
  return (
    <section aria-label={`What to do with ${u.name}`} className="rounded-tile border border-warn/30 bg-warn-soft px-3.5 py-3" data-upload="asking">
      <p role="status" className="font-semibold [overflow-wrap:anywhere]">{u.message}</p>
      {what && <p className="mt-1 break-words">{what}</p>}
      <div className="mt-3 flex flex-wrap gap-2.5">
        {u.choices?.map((c) => <Button key={c.key} variant={c.key === "replace" ? "primary" : "default"} onClick={() => answerUpload(u.id, c.key)}>{c.label}</Button>)}
      </div>
    </section>
  );
}

const STATE: Record<Upload["state"], string> = {
  waiting: "Waiting", sending: "Uploading", asking: "Needs your answer", done: "Uploaded", skipped: "Skipped: nothing was sent",
  stopped: "Stopped: nothing was saved", failed: "Not uploaded", cut: "The connection broke. What was sent is kept while this page is open, so you can carry on from there.",
  held: "Waiting for your AWS sign-in",
};
const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

/** `waiting`: how many more wait for an answer, above this list. */
function Uploads({ list, waiting, clear }: { list: Upload[]; waiting: number; clear: () => void }) {
  const going = list.filter((u) => u.state === "waiting" || u.state === "sending").length;
  const done = list.filter((u) => u.state === "done").length, open = list.some(underWay);
  return (
    <section aria-label="Uploads" className="rounded-tile border border-line">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-3">
        <SubHead className="text-[14px] font-semibold">
          {going ? `Uploading ${going} of ${files(list.length)}` : done === list.length ? `${files(done)} uploaded and checked` : `${done} of ${files(list.length)} uploaded`}
        </SubHead>
        {open || waiting ? <span className="text-caption text-muted">Keep this page open</span> : <button type="button" onClick={clear} className={LINK}>Clear finished</button>}
      </div>
      <ul className="divide-y divide-line border-t border-line">{list.map((u) => <UploadRow key={u.id} u={u} />)}</ul>
    </section>
  );
}

/** One upload: how far it is, and what can be done about it now. */
function UploadRow({ u }: { u: Upload }) {
  const percent = u.size ? Math.floor((u.sent / u.size) * 100) : 0;
  const finishing = u.state === "sending" && u.size > 0 && u.sent >= u.size;
  const under = u.state === "failed" || u.state === "stopped" || u.state === "skipped" || u.state === "cut";
  const live = u.state === "sending" && !finishing;
  // The words change with the state, not with each piece, so a screen reader is not told every step.
  const said = finishing ? "Finishing" : u.again ? "The connection broke. Trying again…" : u.state === "failed" && u.message ? `${STATE.failed}. ${u.message}` : u.state === "done" && u.message ? u.message : STATE[u.state];
  return (
    <li className="px-3.5 py-3" data-upload={u.state}>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <p className="min-w-0 flex-1 basis-32 font-medium [overflow-wrap:anywhere]">{u.name}</p>
        {((live && !u.again) || u.state === "cut" || u.state === "held") && <span className="font-mono text-[12.5px] text-muted">{sizeWords(u.sent)} of {sizeWords(u.size)}</span>}
        <span role="status" className={cn(live && !u.again && "sr-only", under && "order-last w-full break-words text-caption", u.state === "failed" ? "text-crit" : u.state === "cut" ? "text-fg" : "text-muted", !under && !u.again && "font-mono text-[12.5px]")}>
          {u.state === "done" ? <StatusPill tone="ok" className="font-sans">{said}</StatusPill> : said}
        </span>
        {(u.state === "waiting" || u.state === "held" || live) && <button type="button" className={LINK} aria-label={`Stop ${u.name}`} onClick={() => stopUpload(u.id)}>Stop</button>}
        {(u.state === "failed" || u.state === "stopped") && !u.big && <button type="button" className={LINK} aria-label={`Try again ${u.name}`} onClick={() => tryUploadAgain(u.id)}>Try again</button>}
      </div>
      {["sending", "waiting", "cut", "held"].includes(u.state) && (
        <div {...(u.state === "sending" ? { role: "progressbar", "aria-label": `Upload of ${u.name}`, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": percent } : { "aria-hidden": true })}
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-panel-2">
          <div className={cn("h-full rounded-full transition-[width]", u.state === "cut" ? "bg-warn" : "bg-accent")} style={{ width: `${percent}%` }} />
        </div>
      )}
      {live && u.size >= LARGE && <p className="mt-2 text-caption text-muted">This is a large file, so it can take hours. Leave this page open and the computer on.</p>}
      {u.state === "cut" && (
        <div className="mt-2.5 flex flex-wrap gap-2.5">
          <Button variant="primary" aria-label={`Carry on ${u.name}`} onClick={() => carryOnUpload(u.id)}>Carry on</Button>
          <Button aria-label={`Stop ${u.name}`} onClick={() => stopUpload(u.id)}>Stop</Button>
        </div>
      )}
    </li>
  );
}
