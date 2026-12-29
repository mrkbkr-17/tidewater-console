import { lazy, Suspense } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { NotHere } from "@/components/blocks/not-here";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { useCatalog } from "@/components/blocks/tool-catalog";
import { ReadProblem } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { tabPath, usePlugins, type PluginInfo } from "@/lib/plugins";
import { usePressing } from "@/lib/once";
import { pageCode } from "@/lib/page-code";
import { useMe } from "@/lib/queries";
import { toolSetupPath, usePress, useToolView } from "@/lib/tool-page";
import { wordsOf } from "@/pages/aws-connection";
import { useSameAccount, Y } from "@/pages/setup/choices";
import { T as S3 } from "@/pages/setup/tools/words";
import { Removal } from "@/pages/tool-remove/Removal";
import { RemoveTool } from "@/pages/tool-remove/RemoveTool";
import { leavingOf } from "@/pages/tool-remove/state";
import { useBefore } from "./before";
import { Missing } from "./not-installed";
import { Acts, Section } from "./parts";
import { T } from "./words";

/** The page before a tool is installed. Loaded only when it is needed. */
const Before = lazy(() => pageCode(() => import("./BeforeInstall"), "tool-page/BeforeInstall").then((m) => ({ default: m.BeforeInstall })));
const HeroConnect = lazy(() => pageCode(() => import("./BeforeInstall"), "tool-page/BeforeInstall").then((m) => ({ default: m.HeroConnect })));
const NONE = "/";
/** The tool's first tab, or Home when it has none. */
export const firstTab = (p: PluginInfo) => (p.tabs[0] ? tabPath(p.id, p.tabs[0].key) : NONE);

/** /tools/<tool>: a tool's own page before it is on. Once it is on, the tool's own tabs are its page. */
export function ToolPage() {
  const { tool = "" } = useParams();
  const leaving = leavingOf(useLocation().state);   // it is being removed, or was just now
  return leaving ? <Removal plugin={tool} leaving={leaving} otherwise={<AsItIs />} /> : <AsItIs />;
}

/** The page of a tool that is here and off, or not here. */
function AsItIs() {
  const { tool = "" } = useParams();
  const me = useMe().data;
  const plugins = usePlugins(me);
  const catalog = useCatalog(me);
  const listed = catalog.data?.tools.find((t) => t.page && (t.id === tool || t.ids?.includes(tool)));
  const info = plugins.data?.plugins.find((p) => p.id === tool || listed?.ids?.includes(p.id));
  if (!plugins.data) return plugins.error ? <ReadProblem error={plugins.error} again={plugins.refetch} asking={plugins.isFetching} /> : <Loading what="the page" />;
  if (info) return info.setup_page ? <Installed key={info.id} info={info} /> : <Navigate to={firstTab(info)} replace />;
  if (listed) return <Suspense fallback={<Loading what="the page" />}><Missing tool={listed} /></Suspense>;
  if (catalog.isPending && catalog.fetchStatus !== "idle") return <Loading what="the page" />;
  return <NotHere list={plugins.data} plugin={tool} gone="There is no such tool here. It may have been removed, or the link is old." />;
}

/** Installed and off, or its setup left half-way. */
function Installed({ info }: { info: PluginInfo }) {
  const view = useToolView(info.id, true, 10_000);
  const send = usePress(info.id), { busy, problem: wrong, press } = usePressing();
  const go = useNavigate();
  const same = useSameAccount(info.id);
  // Nothing begun yet: the page the tool had before it was installed goes on, with the way to connect it.
  const fresh = !!view.data && view.data.runs && !view.data.page.on && !view.data.state?.begun;
  const before = useBefore(info.id, fresh);
  if (!view.data) return view.error ? <ReadProblem error={view.error} again={view.refetch} asking={view.isFetching} /> : <Loading what="the page" />;
  const { page, state, runs } = view.data;
  if (page.on) return <Navigate to={firstTab(info)} replace />;
  const half = !!state?.begun;
  const begin = (action: "start" | "again") => press(async () => { await send(action); go(toolSetupPath(info.id)); }, { stays: true });
  if (fresh && before.waiting) return <Loading what="the page" />;
  const remove = runs && <RemoveTool plugin={info.id} about={wordsOf({ tool: info.id, name: page.name })} connected={false} link />;
  if (fresh && before.page) return (
    <Suspense fallback={<Loading what="the page" />}>
      <Before page={before.page} pill={T.before.pills.is} good top={!!wrong && <Problem error={wrong} />} act={<HeroConnect busy={busy} onPress={() => void begin("start")} />}
        end={<Button variant="primary" disabled={busy} onClick={() => void begin("start")}>{T.before.connect}</Button>} />
      <div className="mt-4">{remove}</div>
    </Suspense>
  );
  return (
    <div className="flex flex-col gap-5">
      <PageHead title={page.name} pills={false} sub={half ? T.offPage.half(state!.step <= 2 ? T.mayDo : state!.step <= 4 ? Y.title : S3.confirm.of(page.name)) : T.offPage.sub} />
      <div className="flex max-w-[700px] flex-col gap-4">
        {!runs ? <Section><p>{T.offPage.owner}</p></Section> : half ? (
          <Section>
            <h2 className="font-medium">{T.offPage.carry}</h2><p className="mt-2">{T.offPage.kept}</p>
            <Acts className="mt-3.5"><Button asChild variant="primary"><Link to={toolSetupPath(info.id)}>{T.offPage.carryOn}</Link></Button>
              <Button disabled={busy} onClick={() => void begin("again")}>{T.offPage.again}</Button></Acts>
          </Section>
        ) : (
          <Section>
            <h2 className="font-medium">{T.offPage.setUp(page.name)}</h2><p className="mt-2">{T.offPage.how(page.name, page.levels.length < 2, same?.name)}</p>
            <Acts className="mt-3.5"><Button variant="primary" disabled={busy} onClick={() => void begin("start")}>{T.offPage.setUp(page.name)}</Button></Acts>
          </Section>
        )}
        {!!wrong && <Problem error={wrong} />}
        <Section title={T.offPage.shows}><p className="text-muted">{page.shows}</p></Section>
        {remove}
      </div>
    </div>
  );
}
