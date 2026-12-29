import { ArrowLeft } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Loading } from "@/components/blocks/page-head";
import { getJson } from "@/lib/api";
import { isTeam, useMe } from "@/lib/queries";
import { keep, stored } from "@/lib/stored";
import { carryOn, CHOICE, useIdentityCenter, type SignInChoice } from "@/pages/sign-in/state";
import { useOrder } from "@/pages/setup/order/state";
import { useKept } from "@/pages/setup/kept";
import { offered, useSetupTools } from "@/pages/setup/tools/state";
import { asksSetup, useFirstRun } from "./state";
import { W } from "./words";

// What takes the console team to the setup when something in it waits, and the ways out of it again.

const SEEN = "tw_first_run_shown";
/** On the address of "Back to the console": a link opened in a new tab brings no sessionStorage with it, so the address says it. */
export const LEFT = "#from-setup";

/** Setup is not opened by itself again in this browser tab. */
export const leaveSetup = () => sessionStorage.setItem(SEEN, "1");
const OUT = { to: "/" + LEFT, onClick: leaveSetup };
/** "Back to the console", at the top of every setup page. A plain link: setup stays where it was, and nothing is sent. */
export function ToConsole() {
  return (
    <Link {...OUT}
      className="inline-flex min-h-[44px] items-center gap-1.5 self-start text-[15px] font-medium text-accent">
      <ArrowLeft className="size-4" aria-hidden />{W.toConsole}
    </Link>
  );
}

/** "Skip for now", before a tool is set up: the same way out. The steps stay to do, and Home says so. */
export const SkipForNow = ({ className }: { className?: string }) => <Link {...OUT} className={className}>{W.skip}</Link>;

/** A tool installed since the last visit brings setup steps: the console team is taken to them once per browser session
 *  (sessionStorage), at their first page after signing in. Leaving the steps for later is always possible. Someone who opens
 *  Settings > AWS connection or a tool's settings stays there: after a disconnect setup waits again, and the link to the stack is there.
 *  Drawn only once the first setup's sign-in part is over (useFirstSetup). */
export function FirstRunNudge() {
  const me = useMe();
  const { pathname: where, hash } = useLocation();
  const go = useNavigate();
  if (hash === LEFT) sessionStorage.setItem(SEEN, "1"); // before setup is asked for: this tab came from it
  const ask = asksSetup(me.data) && !sessionStorage.getItem(SEEN);
  const run = useFirstRun(ask);
  const order = useOrder(ask);
  const chosen = useSetupTools(ask);   // which tools the person chose in the first setup, where the server keeps it
  useEffect(() => { if (hash === LEFT) go(where, { replace: true }); }, [hash]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!run.data || chosen.isPending || !order.ready || sessionStorage.getItem(SEEN)) return;
    sessionStorage.setItem(SEEN, "1");
    // The first setup's tools part is still open (never answered, or a chosen tool is not on yet): there. Skipped, or all chosen tools are
    // on: the tools that were offered are not asked about again.
    const { picked, first_setup, tools } = chosen.data ?? {}, steps = run.data.steps ?? [];
    const open = first_setup === true && (steps.some((s) => offered(s.tool)) || Object.keys(tools ?? {}).some(offered));
    const waits = run.data.phase === "steps" && (picked ? steps.some((s) => s.state !== "done" && s.state !== "skipped" && !offered(s.tool)) : (run.data.pending ?? 0) > 0);
    if ((order.open || open || waits) && where !== "/first-run" && where !== "/settings/aws" && !where.startsWith("/settings/tools/") && !where.startsWith("/setup/budget")) go("/first-run");
  }, [run.data, chosen.isPending, order.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Pages open to an admin while the sign-in part of the first setup is still to do. (So are the sign-in pages themselves.) */
const OPEN = ["/settings/aws", "/settings/appearance"];
/** This browser saw that the first setup is over here, so later visits do not wait for the server to say it before the menu is drawn.
 *  Only about waiting: the server is asked all the same, and its answer counts. Taken away as soon as it says otherwise. */
export const SETUP_OVER = "tw_first_setup_over";

/** Where the first setup stands, for the page about to be drawn (GET /api/v1/signin-choice, first_setup):
 *  "wait": not known yet; "go": to the setup; "open": draw the page. left: the setup is still to do, and the person left it for now. `over`: that part is known to be over, or is not this
 *  person's. It is about order, not safety: the server checks every request itself. Anyone who is no admin, sample mode, and a
 *  choice that cannot be read are let through. */
export function useFirstSetup(): { gate: "wait" | "go" | "open"; over: boolean; left?: boolean } {
  const { pathname, hash } = useLocation();
  if (hash === LEFT) leaveSetup();
  const me = useMe();
  const team = isTeam(me.data) && !me.data?.sample;
  const choice = useQuery({ queryKey: ["signin-choice"], queryFn: () => getJson<SignInChoice>(CHOICE), enabled: team, retry: false });
  // Nobody is moved on an old answer (skipped in another tab, say): it is asked once more for the page being opened.
  const [sure, setSure] = useState<string | null>(null);
  const through = useRef<boolean | null>(null);   // let through once: a later look never takes a page, and what was typed on it, away for "Loading"
  through.current ??= stored(SETUP_OVER) !== null;
  const failed = useRef(false);
  if (me.isError) failed.current = true;   // the console's frame says why

  // A tool's connection, where the first setup's failed test leads to: how to take the tool out of the stack.
  const free = pathname.startsWith("/sign-in/") || (hash === "#aws-connection" && pathname.startsWith("/settings/tools/")) || OPEN.includes(pathname.replace(/(.)\/+$/, "$1"));
  const held = team && !choice.isError && choice.data?.first_setup === true;
  const old = held && !free && sure !== pathname;
  const over = !!me.data && (!team || choice.isError || (!!choice.data && !held));
  if (over) through.current = true;
  useEffect(() => { if (held) keep(SETUP_OVER, null); else if (over && stored(SETUP_OVER) === null) keep(SETUP_OVER, "1"); }, [held, over]);
  const order = useOrder(held);   // the tools are asked about first then, so "Skip for now" there leads to Home with this part still to do
  const { refetch } = choice;
  useEffect(() => { if (old) void refetch().then(() => { setSure(pathname); }); }, [old, pathname, refetch]);

  // A page of the setup is drawn once it is known where the person is (setup/kept.ts); a later look takes no page away.
  const kept = useKept(asksSetup(me.data));
  if (/^\/(first-run|setup)(\/|$)/.test(pathname) && asksSetup(me.data) && kept.isPending) return { gate: "wait", over };
  if (free) return { gate: "open", over };
  if (held) {
    if (old || !order.ready) return { gate: "wait", over };
    if (order.error) return { gate: "open", over };
    const left = order.open && sessionStorage.getItem(SEEN) !== null;
    return { gate: left || (order.open && /^\/first-run(\/|$)/.test(pathname)) ? "open" : "go", over, left };
  }
  return { gate: over || through.current || (!me.data && failed.current) ? "open" : "wait", over };
}

/** Stands in for a page until it is known whether setup comes first. */
export const Waiting = () => <main className="p-6"><Loading what="the page" /></main>;

/** Into the first setup: where it stands. On a server that keeps no choices that is the sign-in part: the page the person was on, or its first
 *  question while nothing was chosen. */
export function ToSignInPart() {
  const order = useOrder();
  const chosen = useQuery<SignInChoice>({ queryKey: ["signin-choice"], enabled: false }).data?.choice === "aws";
  const ic = useIdentityCenter(chosen);
  if (order.open) return <Navigate to="/first-run" replace />;
  if (chosen && ic.isPending) return <Waiting />;
  return <Navigate to={chosen && ic.data ? carryOn(ic.data) : "/sign-in/choose"} replace />;
}
