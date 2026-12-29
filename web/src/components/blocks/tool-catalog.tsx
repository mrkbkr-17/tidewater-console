import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { NoData } from "@/components/blocks/no-data";
import { CardFailed, CardWaiting, useFailure } from "@/components/blocks/tool-read";
import { ListCard } from "@/components/blocks/tiles";
import { CopyBox } from "@/components/ui/copy-box";
import { StatusPill, type Tone } from "@/components/ui/status-pill";
import { getJson } from "@/lib/api";
import { toolCount, usePlugins } from "@/lib/plugins";
import { listedId, listedTools, offTools, toolPath, useToolStates } from "@/lib/tool-page";
import type { Me } from "@/lib/types";

/** A tool of the list of tools that can plug in, with its state in this console and the steps to add it. */
export interface CatalogTool {
  id: string; name: string; what: string; version?: string;
  state: "installed" | "not_answering" | "starting" | "refused" | "available" | "coming";
  steps: { say: string; command: string }[];
  /** Its name and line before it is installed, and what it does when its package has no page of its own (pages/tool-page); the ids it plugs in under, and its package. */
  page?: { name: string; line: string; does: { title: string; text: string }[] };
  ids?: string[]; apt?: string; /** Its place in the list, whatever is installed: the server sends installed ones first. */ place?: number;
}

const PACKAGE = /^tidewater-[a-z0-9][a-z0-9+.-]*$/;
/** A listed tool's own page, when every part of it is sound. */
function ownPage(r: Record<string, unknown>): Pick<CatalogTool, "page" | "ids" | "apt" | "place"> {
  const p = r.page && typeof r.page === "object" ? r.page as Record<string, unknown> : null;
  const does = (Array.isArray(p?.does) ? p.does : []).filter((d): d is Record<string, unknown> => !!d && typeof d === "object")
    .map((d) => ({ title: text(d.title), text: text(d.text) })).filter((d) => d.title);
  if (!p || !text(p.name)) return {};
  return { page: { name: text(p.name), line: text(p.line), does }, ids: (Array.isArray(r.ids) ? r.ids : []).map(text).filter(Boolean),
    apt: PACKAGE.test(text(r.apt)) ? text(r.apt) : undefined, place: typeof r.place === "number" ? r.place : undefined };
}

/** The list of tools; `source` says where the server has it from, `checked_at` when it last looked. */
export interface CatalogAnswer { tools: CatalogTool[]; source?: string; checked_at?: number | null;
  /** The ids of the tools that became ready to add; only for who may install one (tidewater_console/tool_install/new_tools.py). */ new?: string[] }

/** A tool's name in a line that already says Tidewater: "Tidewater for Amazon S3" is "Amazon S3". */
export const shortName = (name: string) => name.replace(/^Tidewater (for )?/, "");

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The tool list as far as it is sound: a tool needs a text id; a part of an odd shape is left out, never the page. */
export function cleanCatalog(raw: unknown): CatalogAnswer {
  const doc = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const tools: CatalogTool[] = [];
  for (const t of Array.isArray(doc.tools) ? doc.tools : []) {
    if (!t || typeof t !== "object") continue;
    const r = t as Record<string, unknown>;
    const id = text(r.id);
    if (!id) continue;
    const steps = (Array.isArray(r.steps) ? r.steps : []).filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
      .map((s) => ({ say: text(s.say), command: text(s.command) })).filter((s) => s.say || s.command);
    tools.push({ id, name: text(r.name) || id, what: text(r.what), version: text(r.version) || undefined,
      state: text(r.state) as CatalogTool["state"], steps,
      ...ownPage(r) });
  }
  return { tools, source: typeof doc.source === "string" ? doc.source : undefined,
    checked_at: typeof doc.checked_at === "number" ? doc.checked_at : null,
    ...(Array.isArray(doc.new) ? { new: doc.new.map(text).filter(Boolean) } : {}) };
}

/** The list of tools that can plug in, read again every minute. */
export const useCatalog = (me?: Me) =>
  useQuery({ queryKey: ["catalog"], enabled: !!me, retry: false, staleTime: 30_000, refetchInterval: 60_000,
    queryFn: async () => cleanCatalog(await getJson<unknown>("/api/v1/catalog")) });

const STATE: Record<CatalogTool["state"], [Tone, string]> = {
  installed: ["ok", "Plugged in"], not_answering: ["warn", "Not answering"], starting: ["info", "Starting"], refused: ["crit", "Refused"],
  available: ["info", "Ready to add"], coming: ["muted", "Coming"],
};

/** The pill of a tool's state: its colour and word. A state this console does not know is said as it came. */
export const toolState = (state: CatalogTool["state"]): [Tone, string] => (Object.hasOwn(STATE, state) ? STATE[state] : ["muted", state || "Not known"]);

function ToolRow({ tool, own, off }: { tool: CatalogTool; /** The address of its own page. */ own?: string; /** Installed, not turned on. */ off?: boolean }) {
  const [open, setOpen] = useState(false);
  const [tone, word] = off ? ["muted" as const, "Off"] : toolState(tool.state);
  const canAdd = !own && tool.state === "available" && tool.steps.length > 0;
  const deadEnd = tool.state === "available" && !canAdd && !own;
  return (
    <div className="flex flex-col gap-1.5 border-t border-line px-[18px] py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">{tool.name}</span>
        {tool.version && <span className="min-w-0 break-all font-mono text-[12px] text-muted">{tool.version}</span>}
        <StatusPill tone={tone}>{word}</StatusPill>
        {own && (tool.state === "available" || tool.state === "coming" || off) && <Link to={own} className="ms-auto text-caption font-medium text-accent" aria-label={`Open the page of ${tool.page!.name}`}>Open its page</Link>}
        {canAdd && (
          <button type="button" className="ms-auto text-caption font-medium text-accent" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide steps" : "How to add"}
          </button>
        )}
      </div>
      {tool.what && <p className="break-words text-caption text-muted [overflow-wrap:anywhere]">{tool.what}</p>}
      {deadEnd && <p className="text-caption text-muted">The steps to add it are not in this list yet. See the tool's own guide.</p>}
      {canAdd && open && (
        <ol className="mt-1 flex flex-col gap-2">
          {tool.steps.map((s, i) => (
            <li key={i} className="flex flex-col gap-1.5 text-[13px]">
              {s.say && <span className="break-words [overflow-wrap:anywhere]">{s.say}</span>}
              {s.command && <CopyBox text={s.command} />}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** The card's name on Home, in Customize and on Services: the one way to add a tool once the first is there. */
export const ADD_TOOLS = "Tools you can add";
/** Every tool that can plug into this console, with its state here. */
export function ToolCatalog({ me, compact = false }: { me?: Me; compact?: boolean }) {
  const title = ADD_TOOLS;
  const list = useCatalog(me);
  const plugins = usePlugins(me).data;
  const off = offTools(useToolStates(me, plugins).data);
  const pages = listedTools(me, list.data?.tools);
  const ownOf = (t: CatalogTool) => (pages.includes(t) ? toolPath(listedId(t, plugins?.plugins)) : undefined);
  const failure = useFailure("catalog", list);
  const tools = list.data?.tools || [];
  if (failure && !list.data) {
    const why = failure instanceof Error && failure.message ? failure.message : "no answer";
    return (
      <ListCard title={title} id="tools">
        <CardFailed what={title} again={list.refetch} asking={list.isFetching} className="px-[18px] pb-4">
          <p role="alert" className="break-words text-[13px] text-warn">The tool list could not be loaded: {why}</p>
        </CardFailed>
      </ListCard>
    );
  }
  // Switched off on purpose: no card. Otherwise an empty list says so (Home points at it: "Add one from the list below").
  if (!list.data) return <ListCard title={title} id="tools"><CardWaiting what="the list of tools" className="px-[18px] pb-4" /></ListCard>;
  if (tools.length === 0 && list.data.source === "off") return null;
  if (tools.length === 0) {
    return (
      <ListCard title={title} id="tools">
        <NoData className="px-[18px] pb-4 pt-0" why="The list of tools is empty just now." next="The console looks again by itself. A tool's own guide also says how to add it." />
      </ListCard>
    );
  }
  // Counted as Home's number and Services count them: the tools here, not the lines of this list (it also has the ones to come).
  const { ok: plugged, all } = toolCount(plugins) ?? { ok: tools.filter((t) => t.state === "installed").length, all: tools.length };
  const from = list.data.source === "published" ? " The list of released tools is checked once a day."
    : list.data.source === "built-in, not reached" ? " Built-in list: the published one could not be reached."
    : list.data.source === "published, not reached" ? " Last good copy: the newest published list could not be reached." : "";
  const sub = (plugged ? `${plugged} of ${all} plugged in. Each one adds its own tabs and Home items.`
    : "None plugged in yet. Each tool adds its own tabs, Home items and Now lines when you add it.") + from;
  return (
    <ListCard title={title} sub={sub} id="tools">
      {(compact ? tools.filter((t) => t.state !== "coming") : tools).map((t, i) => <ToolRow key={`${t.id}:${i}`} tool={t} own={ownOf(t)} off={off.has(listedId(t, plugins?.plugins))} />)}
      {compact && tools.some((t) => t.state === "coming") && (
        <div className="border-t border-line px-[18px] py-3 text-caption text-muted">
          Coming: {tools.filter((t) => t.state === "coming").map((t) => shortName(t.name)).join(", ")}.{" "}
          <Link to="/services" className="font-medium text-accent">See them all</Link>
        </div>
      )}
    </ListCard>
  );
}
