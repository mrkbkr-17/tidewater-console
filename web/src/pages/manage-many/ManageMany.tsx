import { useParams, useSearchParams } from "react-router-dom";
import { Loading } from "@/components/blocks/page-head";
import { usePicked } from "@/lib/manage-many";
import { NOTHING } from "@/lib/pick-across";
import { isTeam, useMe } from "@/lib/queries";
import { useItemName } from "@/shell/item-name";
import { CheckPage } from "./CheckPage";
import { FormPage } from "./FormPage";
import { ListPage } from "./ListPage";
import { NotesPage } from "./Notes";
import { RunPage } from "./RunPage";
import { M } from "./words";

/** /settings/tools/<tool>/manage: letting a tool manage some or all of what is in AWS already. Five pages: the list, the form,
 *  Check, how it goes, and the buckets to know about. */
export function ManageManyPage() {
  const { plugin = "", "*": rest = "" } = useParams();
  const me = useMe();
  useItemName(M.have);
  if (me.isLoading) return <Loading what="the page" />;
  return isTeam(me.data) ? <Steps plugin={plugin} step={rest} /> : null;
}

/** The page for the address. The ticks live here, so they stay from page to page. */
function Steps({ plugin, step }: { plugin: string; step: string }) {
  const [picked, setPicked] = usePicked(plugin);
  const id = useSearchParams()[0].get("plan");
  if (step === "form") return <FormPage plugin={plugin} picked={picked} />;
  if (step === "check" && id) return <CheckPage plugin={plugin} id={id} started={() => setPicked(NOTHING)} />;
  if (step === "run") return <RunPage plugin={plugin} setPicked={setPicked} />;
  if (step === "notes") return <NotesPage plugin={plugin} setPicked={setPicked} />;
  return <ListPage plugin={plugin} picked={picked} setPicked={setPicked} />;
}
