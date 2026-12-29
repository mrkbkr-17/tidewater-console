import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { useWaits } from "@/lib/one-window";
import { toolApi, usePress, type ToolView } from "@/lib/tool-page";
import { save } from "@/pages/first-run/ConnectAws";
import { Note, Rich } from "@/pages/first-run/connect-parts";
import { C } from "@/pages/first-run/connect-words";
import type { View } from "@/pages/first-run/StepView";
import { W } from "@/pages/first-run/words";
import { useAwsAccount } from "@/pages/sign-in/state";
import { CHOICES_KEY, useSameAccount } from "@/pages/setup/choices";
import { aboutAnswers } from "@/pages/setup/choices/LevelAsks";
import { Elsewhere, useElsewhere } from "@/pages/tool-page/elsewhere";
import { Confirm, Done, isTyped, pageOnAws, Paste, ToAws, useRun } from "@/pages/tool-page/ToolSetup";
import { CONFIRM, UPLOAD } from "./modes";
import { NewAccount, OtherAccountPage } from "./account";
import { useToolsAccount } from "./parts";
import { readOther } from "./state";
import { FinishLater } from "@/pages/setup/order/later";

// EC2 and Redshift in the first setup, from "Confirm on AWS" on: S3's page and words, with the file, the link back, the account check and
// the test of the tool's own page (tool_steps/tool_page.py). The step itself (turn-on) is asked again once the tool is on.

/** The level and the region the setup file is made with. */
export interface Picked { level: string; region: string }
/** The level and the region just picked, when this page takes a file to AWS; null: the page is drawn as the tool sent it. */
export function pickedFor(view: View | undefined): Picked | null {
  const { level, region } = view?.values ?? {};
  return view?.mode === CONFIRM && view.link?.url.includes(UPLOAD) && level && region ? { level, region } : null;
}

/** Saves the setup file, which only a button that says so asks for. `picked`: for these choices; without, the same file once more. */
export function useSetupFile(tool: string, read: UseQueryResult<ToolView>) {
  const press = usePress(tool), qc = useQueryClient();
  return async (picked: Picked | null) => {
    try {
      const page = (picked ? await press("first", { ...picked }) : read.data)?.page;
      await save.file(`${toolApi(tool)}/file`, page?.file ?? `tidewater-${tool}-setup.json`);
    } catch (e) {
      if (aboutAnswers(e)) await qc.invalidateQueries({ queryKey: CHOICES_KEY });   // they lead back to where the answer was given (order/state.ts, placeOf)
      throw e;
    }
    await read.refetch();   // it is known now that the file was handed out
  };
}

/** Why AWS's link brought nothing, from the end of the address it leads to: "old" of "#paste-old". */
const whyOf = (mark: string) => (mark.startsWith("#paste-") ? mark.slice("#paste-".length) : "");

/** The page that takes the setup file to AWS and waits there for AWS's answer, for a tool that has a page of its own. */
export function AwsBack({ tool, picked, read, busy: waits, download, back, onward }: { tool: string; picked: Picked; read: UseQueryResult<ToolView>; /** The file is on its way. */ busy: boolean;
  download: (picked: Picked | null) => void; /** To the region. */ back: () => void; /** The tool is on: its step says so. Throws what went wrong. */ onward: () => Promise<void> }) {
  const { busy: pressed, wrong, setWrong, run, fields, said, own, box, setBox } = useRun(tool);
  const mark = useLocation().hash;
  const [why, setWhy] = useState(() => whyOf(mark));   // why AWS's link brought nothing
  const [paste, setPaste] = useState(() => mark.startsWith("#paste"));
  const [fresh, setFresh] = useState(false);   // "I need a new AWS account", in place of the steps
  useEffect(() => { if (mark) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search); }, [mark]);
  const view = read.data, state = view?.state;
  const entered = useAwsAccount().data?.number ?? null;
  const other1 = useSameAccount(tool), same = other1 && (!entered || entered === other1.number) ? other1 : undefined;   // where the tool before it is
  const into = useToolsAccount();
  const there = useElsewhere(view, own);   // AWS's link opened a second page: this one goes on once the server says so (useWaits)
  useWaits(tool, !!state?.begun && state.step === 5 && state.got, (came) => {
    if (!isTyped(box)) return false;
    setWhy(whyOf(came));
    if (came.startsWith("#paste")) setPaste(true);
    void read.refetch();
    return true;
  });
  // Turned on here: on to the next tool.
  const on = view?.page.on === true, going = useRef(false);
  useEffect(() => {
    if (!on || there || going.current) return;
    going.current = true;
    onward().catch((e) => { going.current = false; setWrong(e); });
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  // The value is here, or was another account's: the box to paste it in is not needed any more.
  const past = !!state && (state.step !== 5 || !!view?.other_account);
  useEffect(() => { if (past) { setPaste(false); setWhy(""); } }, [past]);
  // Refused, as another tab was first: what is true now is read again.
  useEffect(() => { if (wrong) void read.refetch(); }, [wrong]); // eslint-disable-line react-hooks/exhaustive-deps
  if (there) return <Elsewhere />;
  if (!view) return read.error ? <Problem error={read.error} /> : <Loading what={W.loading} />;
  if (on || !state) return wrong ? <Problem error={wrong} /> : <Loading what={W.loading} />;
  const busy = pressed || (waits ? "file" : "");
  const { page } = view;
  // The step knows of these choices only once a button here needed it: the download, or AWS's page.
  const here = !!state.first && (state.step > 5 || (state.step === 5 && state.level === picked.level && state.region === picked.region)), has = here && state.got;
  const toAws = () => { setPaste(false); setWhy(""); void run("go", { step: 5 }); };
  const Back = <Button disabled={!!busy} onClick={here && state.step === 5 ? () => { setPaste(false); setWhy(""); } : toAws}>{W.back}</Button>;
  const shared = { page, state, busy, run, fields, Back };
  const other = readOther(view.other_account, view.other_stack);
  const region = (here && state.region) || picked.region, number = same?.number ?? into.number;
  /** AWS's page, once the step knows that it is opened. "": another page has AWS's answer already. */
  const toPage = async () => {
    if (!here && !(await run("first", { ...picked }))) return "";
    return pageOnAws(run, true);
  };
  const later = <FinishLater at={`/first-run?step=${tool}/turn-on${paste && has ? "#paste" : ""}`} />;
  /** The page of the steps, which has "Finish later" among its own buttons. */
  const manages = !(here && (other || state.step > 5)) && !fresh && !(paste && has);
  return (
    <div className="flex flex-col gap-4">
      {here && other ? <OtherAccountPage tool={tool} name={page.name} other={other} stack={page.stack} again={async () => { await run("go", { step: 5 }); }} kept={entered}
          choose={async () => { await run("go", { step: 5 }); back(); }} paste={other.connected ? undefined : async () => { await run("go", { step: 5 }); setPaste(true); }} />
        : here && state.step === 7 ? <Done {...shared} tool={tool} open={() => {}} />
        : here && state.step === 6 ? <Confirm {...shared} anew={async () => { if (await run("other")) await run("go", { step: 5 }); }} />
        : fresh ? <NewAccount back={() => setFresh(false)} />
        : <>
          {Object.hasOwn(C.paste.why, why) && why !== "unusable" && <Note warn><Rich text={C.paste.why[why]} strong="font-semibold" /></Note>}
          {paste && has ? <Paste {...shared} box={box} setBox={setBox} known={view.known?.account} /> : <ToAws tool={tool} level={picked.level} page={page} region={region} account={number} name={into.name} same={same?.name} has={has} busy={!!busy} before={toPage} get={() => download(here ? null : picked)} back={back}
            later={later} paste={() => { setWrong(null); setPaste(true); }} fresh={number ? undefined : () => { setWrong(null); setFresh(true); }} />}
        </>}
      {said && <Problem error={wrong} />}
      {!(here && (other || state.step === 6)) && !manages && later}
    </div>
  );
}
