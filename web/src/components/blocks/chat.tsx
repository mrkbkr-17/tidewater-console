import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CardWaiting } from "@/components/blocks/tool-read";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Problem } from "@/components/blocks/page-head";
import { Full, inputClass } from "@/components/blocks/form-kit";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { postJson } from "@/lib/api";
import { forgetDraft, keepDraft, keptDraft, useDraft, useHere } from "@/lib/drafts";
import { nowhere } from "@/lib/focus";
import { useOnce } from "@/lib/once";
import { fmt } from "@/lib/numbers";
import { useToast } from "@/shell/toast";
import { Time } from "@/components/ui/time";
import { chatApi, type ChatCard, type ChatDoc, type ChatLine } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// The chat page kind (contract v1, section 4, "Chat"). The tool sends
// its last lines, open cards, pending updates and its status; the console draws them and sends the person's
// message or card answer through its signed send route. A send can change things in the tool, so it is never
// retried, a second send waits for the first, and the typed words stay when it fails.

type Send = { message: string } | { card: string; choice: number } | { card: string; text: string };

/** One line: the person's on the right; the tool's with its updates first, then its words, then one status line. */
function Line({ line }: { line: ChatLine }) {
  const mine = line.who === "owner";
  return (
    <li className={cn("flex flex-col gap-1", mine ? "items-end" : "items-start")} data-who={line.who}>
      {!mine && !!line.updates?.length && (
        <ul className="flex max-w-[min(42rem,100%)] flex-col gap-0.5 border-s-2 border-accent/50 ps-3 text-caption text-muted" aria-label="Updates">
          {line.updates.map((u, i) => <li key={i}>{u}</li>)}
        </ul>
      )}
      <p className={cn("max-w-[min(42rem,100%)] whitespace-pre-wrap break-words rounded-card px-4 py-2.5",
        mine ? "bg-accent/15 text-fg" : "border border-line bg-panel")}>{line.text}</p>
      {!mine && line.status && <p className="max-w-[min(42rem,100%)] ps-1 text-caption text-muted" data-testid="line-status">{line.status}</p>}
      {line.at && <Time at={line.at} look="ago" className="px-1 text-[11px] text-faint" />}
    </li>
  );
}

/** An open card: its words, each choice a button (the tool's suggested one marked, never chosen for the person),
 *  and a box for the person's own words when the card takes them. */
function CardView({ card, busy, send, draft }: { card: ChatCard; busy: boolean; send: (b: Send) => void; draft: string }) {
  const [words, setWords] = useState(() => keptDraft<string>(draft) || "");
  useDraft(draft, words, !!words.trim());
  const amber = card.kind !== "proposal"; // the tool's own waiting questions in amber; its proposals plain
  return (
    <li className={cn("flex flex-col gap-3 rounded-card border px-4 py-3", amber ? "border-warn/60 bg-warn-soft" : "border-line bg-panel")}
      aria-label={card.title || card.text} data-card={card.id}>
      <div className="flex flex-col gap-0.5">
        {(card.title || card.project) && (
          <span className="text-caption text-muted">{[card.title, card.project].filter(Boolean).join(" · ")}</span>
        )}
        <p className="whitespace-pre-wrap font-medium">{card.text}</p>
      </div>
      {!!card.choices?.length && (
        <ol className="flex flex-wrap gap-2" aria-label="Choices">
          {card.choices.map((c, i) => {
            const n = i + 1, pick = card.pick === n;
            return (
              <li key={n}>
                <Button type="button" disabled={busy} onClick={() => send({ card: card.id, choice: n })}
                  className={cn("h-auto min-h-[34px] whitespace-normal py-1.5 text-start", pick && "border-accent ring-1 ring-accent/40")}
                  aria-label={`${n}. ${c}${pick ? " (suggested)" : ""}`}>
                  <span className="tabular-nums text-muted">{n}.</span> {c}
                  {pick && <span className="ms-1 rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">Suggested</span>}
                </Button>
              </li>
            );
          })}
        </ol>
      )}
      {(card.more ?? 0) > 0 && <p className="text-caption text-muted">{fmt(card.more)} more choice{card.more === 1 ? "" : "s"} in Needs you.</p>}
      {card.words && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (words.trim()) send({ card: card.id, text: words }); }}>
          <input className={cn(inputClass(false), "min-h-[34px] w-auto min-w-0 flex-1")} value={words} maxLength={300} disabled={busy}
            onChange={(e) => setWords(e.target.value)} placeholder="Or your own words" aria-label={`Your own words for: ${card.text}`} />
          <Button type="submit" disabled={busy || !words.trim()}>Answer</Button>
          {words.length >= 300 && <div className="basis-full"><Full value={words} max={300} /></div>}
        </form>
      )}
    </li>
  );
}

/** The page kind "chat": the lines, the cards that ask something, and the box to write in. A message is sent once and never again by itself, as nobody can know whether a failed send went through. */
export function ChatView({ doc, plugin, tab, pluginName }: { doc: ChatDoc; plugin: string; tab: string; pluginName: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const here = useHere();
  // What is being written is kept when the person goes to another page and back. Not once it is sent: offered again, it
  // could be sent twice. A send that failed gives it back.
  const draft = `chat ${plugin} ${tab}`;
  const keyOf = (b: Send) => ("message" in b ? draft : `${draft} ${b.card}`);
  const [text, setText] = useState(() => keptDraft<string>(draft) || "");
  useDraft(draft, text, !!text.trim());
  // What the box holds now, for a send that fails later: more may have been typed since it left.
  const inBox = useRef(text);
  inBox.current = text;
  const send = useMutation({
    mutationFn: (b: Send) => postJson<unknown>(chatApi(plugin, tab), b),
    retry: false,
    onMutate: (b) => forgetDraft(keyOf(b)),
    onError: (e, b) => {
      if ("message" in b) { if (inBox.current.trim()) keepDraft(draft, inBox.current); }
      else if ("text" in b) keepDraft(keyOf(b), b.text);
      if (!here.current) toast(e.message, "crit");
    },
    onSuccess: (_, b) => {
      // Only what was sent goes: what was typed after it while the send was on its way stays.
      if ("message" in b) setText((now) => (now.startsWith(b.message) ? now.slice(b.message.length).trimStart() : now));
    },
    // Read the chat again after a failed send too: a send that timed out or came back unreadable may have gone
    // through, and the person should see that before sending again.
    onSettled: () => qc.invalidateQueries({ queryKey: ["plugins", plugin] }),
  });
  const busy = send.isPending;
  // A send ends with its button off (the box is empty) or its card gone: the keyboard goes on in the message box.
  // Not on a touch screen, where that would bring up the on-screen keyboard.
  const box = useRef<HTMLTextAreaElement>(null);
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current && !busy && nowhere() && !window.matchMedia?.("(pointer: coarse)").matches) box.current?.focus();
    sent.current = busy;
  }, [busy]);
  const once = useOnce();
  const go = (b: Send) => once(() => send.mutateAsync(b));
  const submit = (e: FormEvent) => { e.preventDefault(); if (text.trim()) go({ message: text }); };
  const lines = doc.lines || [];
  const cards = doc.cards || [];
  return (
    <div className="flex flex-col gap-4">
      {doc.status && (
        <p className="flex items-center gap-2 text-[14px] text-muted" data-testid="chat-status">
          <span className="size-2 shrink-0 rounded-full bg-accent" aria-hidden />{doc.status}
        </p>
      )}
      <Card className="flex flex-col gap-4 p-5">
        {lines.length === 0
          ? <p className="text-muted">Nothing said yet. Ask {pluginName} something below.</p>
          : <ol className="flex flex-col gap-4" aria-label="Conversation" aria-live="polite" aria-relevant="additions">{lines.map((l, i) => <Line key={i} line={l} />)}</ol>}
        {busy && <CardWaiting what="a reply" first="Waiting for a reply…" />}
      </Card>
      {cards.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Open questions">
          <h2 className="card-label">Waiting for you</h2>
          <ul className="flex flex-col gap-3">{cards.map((c) => <CardView key={c.id} card={c} busy={busy} send={go} draft={`${draft} ${c.id}`} />)}</ul>
        </section>
      )}
      {!!doc.updates?.length && (
        <section className="rounded-card border border-accent/40 bg-accent/5 px-4 py-3" aria-label="New since you last wrote">
          <h2 className="card-label">New since you last wrote</h2>
          <ul className="mt-1 flex flex-col gap-0.5 text-[14px]">{doc.updates.map((u, i) => <li key={i}>{u}</li>)}</ul>
        </section>
      )}
      {send.isError && <Problem error={send.error} />}
      <form className="no-print flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={submit}>
        <textarea ref={box} className={cn(inputClass(false), "min-h-[64px] flex-1 resize-y py-2")} value={text} maxLength={8000}
          onChange={(e) => setText(e.target.value)} aria-label={`Message to ${pluginName}`} placeholder="Write a message"
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e); }} />
        <Button type="submit" variant="primary" disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send"}</Button>
      </form>
      <Full value={text} max={8000} />
    </div>
  );
}
