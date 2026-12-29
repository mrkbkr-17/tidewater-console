import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useMe } from "@/lib/queries";
import { useTellMe } from "./data";
import { TurnOff } from "./Forms";
import { Box } from "./parts";

// What Home says about Tell me, to the console team only.

/** Amber, not red: the tools work, only the message does not. */
export function NotTold() {
  const doc = useTellMe(useMe().data).data;
  const [off, setOff] = useState(false);
  if (doc?.went_off) return (
    <div data-testid="not-told">
      <Box tone="warn" title="You are not being told outside the console" buttons={<Button asChild variant="primary"><Link to="/settings/tell-me">See what to do</Link></Button>}>
        Tell me turned itself off, because its settings file on this computer is damaged. Everything that needs you is listed here.
      </Box>
    </div>
  );
  if (!doc?.not_sent) return null;
  return (
    <div data-testid="not-told">
      <Box tone="warn" title="You are not being told outside the console" buttons={<>
        <Button asChild variant="primary"><Link to="/settings/tell-me">See what to do</Link></Button><Button onClick={() => setOff(true)}>Turn off for now</Button></>}>
        {doc.not_sent === 1 ? "The last message" : `The last ${doc.not_sent} messages`} could not be sent. Everything that needs you is listed here.
      </Box>
      {off && <TurnOff close={() => setOff(false)} />}
    </div>
  );
}

/** One line where nothing needs somebody and Tell me is off. */
export function BeTold() {
  const doc = useTellMe(useMe().data).data;
  if (!doc || doc.on || doc.went_off) return null;
  return <p className="pt-3 text-center text-[13px] text-muted">Not here often? <Link to="/settings/tell-me" className="font-medium text-accent underline underline-offset-2">Be told by email, Slack or Teams</Link></p>;
}
