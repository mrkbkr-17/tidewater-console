import { useState } from "react";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { C, OFF_AT_FIRST } from "@/pages/first-run/connect-words";
import { RegionField } from "@/pages/setup/account-parts";
import { Y } from "./words";

/** "Change" beside the region. Only "Done" keeps what was picked. */
export function RegionCard({ now, done, close, busy, problem }: { now: string; done: (region: string) => void; close: () => void; busy?: boolean; problem?: unknown }) {
  const [region, setRegion] = useState(now);
  return (
    <Sheet open whole onOpenChange={(o) => { if (!o) close(); }} title={Y.region.title} footer={<div className="flex justify-end"><Button variant="primary" disabled={busy} onClick={() => done(region)}>{Y.region.done}</Button></div>}>
      <div className="flex flex-col gap-4"><p className="text-muted">{Y.region.lead}</p><RegionField value={region} onChange={setRegion} />
        {OFF_AT_FIRST.has(region) && <p className="text-[14px] text-muted">{C.details.regionOff}</p>}{problem != null && <Problem error={problem} />}</div>
    </Sheet>
  );
}
