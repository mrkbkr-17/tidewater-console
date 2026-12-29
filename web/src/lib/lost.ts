import { useRef, useState } from "react";
import { ApiError } from "./api";

// A save whose answer never came. It may have arrived all the same, so the page looks at
// what is there before it says how it went, and again before the next Save: a retry neither runs into the person's own first
// try ("saved somewhere else", "there twice") nor reports a save that worked as failed. Nothing is ever sent again by itself.

/** No answer in the console's own words: the line dropped, the time ran out, or something in front of the console answered.
 *  Not the console's answer about a tool that failed, which it marks (`about`): the console is there then, and nothing that reads
 *  this (the away bar, the look after a failure, Updates) may take it for away. */
export const noAnswer = (e: unknown): boolean => e instanceof ApiError
  && (e.status === 0 || (e.about !== "tool" && (e.status < 300 || [502, 503, 504].includes(e.status)) && !!e.details?.startsWith("HTTP ")));
/** It may have gone through: no answer, or the console says that the tool behind it gave none. */
export const unsure = (e: unknown): boolean => noAnswer(e) || (e instanceof ApiError && [502, 503, 504].includes(e.status));

const KEPT = "What you typed is kept: press Save again once the connection is back. It looks first, so nothing is saved twice.";
/** Said when nobody knows whether a save went through, and when it is known that it did not. */
export const LOST_SAVE = `Could not reach the console, so it is not known whether this was saved. ${KEPT}`;
export const NOT_SAVED = "The connection dropped before the console answered, and this is not saved. What you typed is kept: press Save again.";
/** Why it is not known, in the console's own words when it sent some (a tool that did not answer). */
export const lostWords = (e?: unknown) => (e instanceof ApiError && !noAnswer(e) ? `${e.message.replace(/\.?$/, ".")} It is not known whether this was saved. ${KEPT}` : LOST_SAVE);

/** What a settings card needs for that. T: what was sent. */
export function useLostSave<T, D>(q: { refetch: () => Promise<{ status: string; data?: D }> }) {
  /** What was sent and not answered; the next Save looks for it first. */
  const lost = useRef<T | null>(null);
  /** Moves on when the card is opened or closed, so a late answer never writes on another card. */
  const turn = useRef(0);
  /** Said on the card until the next Save, not in a toast that goes away. */
  const [failed, setFailed] = useState("");
  const [looking, setLooking] = useState(false);
  /** What is there now, or null when it cannot be read (a failed read still carries the old answer). */
  const look = async (): Promise<D | null> => {
    setLooking(true);
    try {
      const r = await q.refetch();
      return r.status === "success" && r.data !== undefined ? r.data : null;
    } finally { setLooking(false); }
  };
  const fresh = () => { turn.current++; lost.current = null; setFailed(""); };
  return { lost, turn, failed, setFailed, looking, look, fresh };
}
