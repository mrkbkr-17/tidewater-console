import { useState } from "react";
import { MessageSquare } from "lucide-react";
import { Problem } from "@/components/blocks/page-head";
import { CopyBox } from "@/components/ui/copy-box";
import { Sheet } from "@/components/ui/sheet";
import { postJson } from "@/lib/api";
import { W } from "./words";

/** "Get help from an AI assistant": a fixed text from the server, to copy. Nothing is sent anywhere. */
export function AiHelp({ topic, tool, error }: { topic: string; tool?: string; error?: string }) {
  const [text, setText] = useState<string | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [open, setOpen] = useState(false);
  const show = async () => {
    setOpen(true);
    if (text !== null) return;
    setProblem(null);
    // Not read: the sheet says why, and the next press on the button asks again.
    try { setText((await postJson<{ text: string }>("/api/v1/setup/help", { topic, tool: tool ?? "", error: error ?? "" })).text); } catch (e) { setProblem(e); }
  };
  return (
    <>
      <button type="button" className="inline-flex items-center gap-1.5 self-start text-accent" onClick={() => void show()}>
        <MessageSquare className="size-4" aria-hidden />{W.ai.button}
      </button>
      <Sheet open={open} onOpenChange={setOpen} title={W.ai.title} wide>
        <div className="flex flex-col gap-3">
          <p>{W.ai.lead}</p>
          {text ? <CopyBox text={text} label={W.ai.copy} /> : problem != null ? <Problem error={problem} /> : <p className="text-muted">…</p>}
          <p className="text-caption text-muted">{W.ai.foot}</p>
        </div>
      </Sheet>
    </>
  );
}
