import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { FormView, usePluginActions } from "@/components/blocks/plugin-kit";
import { ReadProblem } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { checkPath, makePlan, manyPath, useManyForm } from "@/lib/manage-many";
import { useOnce } from "@/lib/once";
import { countOf, toPick, type Across, type Pick } from "@/lib/pick-across";
import { settingsPath } from "@/lib/plugins";
import { Buttons, Head, Page } from "./parts";
import { M } from "./words";

// The second page of managing many buckets (ManageMany.tsx).

const ALL: Pick = { all: { q: "" }, except: [] };
/** The name under which what was filled in is kept, so going back from Check does not lose it. */
export const draftOf = (plugin: string) => `manage-many ${plugin}`;

/** What to answer for all that was chosen. Sending it makes the plan, which reads tags and changes nothing. */
export function FormPage({ plugin, picked }: { plugin: string; picked: Across }) {
  const [params] = useSearchParams();
  const all = params.get("all") === "1";
  const pick = all ? ALL : countOf(picked) > 0 ? toPick(picked) : null;
  const q = useManyForm(plugin, pick);
  const navigate = useNavigate(), once = useOnce();
  const returned = (useLocation().state as { returned?: boolean } | null)?.returned === true;
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState(0);
  const [failed, setFailed] = useState<unknown>(null);
  // After a reload what was ticked is gone: back to the list.
  if (!pick) return <Navigate to={manyPath(plugin)} replace />;
  const from = all ? settingsPath(plugin) : manyPath(plugin);
  const back = <Button type="button" onClick={() => navigate(from)}>{M.goBack}</Button>;
  // A refusal belongs to the fields it names, so not usePressing (lib/once.ts); the card in Cards.tsx does the same.
  const send = (fields: Record<string, unknown>) => once(async () => {
    setBusy(true); setFailed(null); setProblems({});
    try {
      const plan = await makePlan(plugin, pick, fields);
      navigate(checkPath(plugin, plan.plan), { state: { all } });
    } catch (e) {
      const named = e instanceof ApiError ? e.fields : {};
      setProblems(named); setRefused((n) => n + 1);
      if (!Object.keys(named).length) setFailed(e);
    } finally { setBusy(false); }
  });
  const d = q.data;
  if (!d) return <Page title={M.title}>{q.error ? <><ReadProblem error={q.error} again={q.refetch} asking={q.isFetching} /><Buttons>{back}</Buttons></> : <Loading what="the form" />}</Page>;
  if (d.one) return <OneBucket plugin={plugin} bucket={d.one.bucket} form={d.one.form} leave={() => navigate(from)} />;
  return (
    <Page title={M.manage(d.count)} sub={M.formLine}>
      <Card className="flex flex-col gap-3">
        <p>{M.formIntro}</p>
        {failed != null && <Problem error={failed} />}
        <FormView plugin={plugin} doc={{ ...d.form!, kind: "form", title: M.manage(d.count), submit: { label: M.toCheck, plan: {} } }} onSubmit={send} busy={busy} problems={problems} refused={refused}
          draft={draftOf(plugin)} returned={returned} beside={back} />
      </Card>
      <Card className="flex flex-col items-start gap-2">
        <Head>{M.groups}</Head><p className="text-muted">{M.groupsLine}</p><Button onClick={() => navigate(manyPath(plugin))}>{M.smaller}</Button>
      </Card>
    </Page>
  );
}

/** Exactly one: the form it has had all along, in its pop-up card, which also offers its settings. */
function OneBucket({ plugin, bucket, form, leave }: { plugin: string; bucket: string; form: string; leave: () => void }) {
  const actions = usePluginActions(plugin, undefined, leave);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    actions.run({ key: "manage-one", label: M.one, form });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <Page title={M.one} sub={bucket}>{actions.panel}</Page>;
}
