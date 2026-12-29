import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Fragment, lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AwayTab } from "@/components/blocks/away-tab";
import { WaysOn } from "@/components/blocks/not-here";
import { Loading } from "@/components/blocks/page-head";
import { Card } from "@/components/ui/card";
import { newClient } from "@/lib/client";
import { pageCode } from "@/lib/page-code";
import { noAnswer } from "@/lib/lost";
import { signedOutInOtherTab } from "@/lib/api";
import { useMe } from "@/lib/queries";
import { startPlaces } from "@/lib/places";
import { BACK, BackPage, OneWindow } from "@/pages/setup/back/BackPage";
import { onTabEvent } from "@/lib/tabs";
import { useWindowTitle } from "@/lib/title";
import { Home } from "@/pages/Home";
import { FirstRunNudge, LEFT, ToSignInPart, useFirstSetup, Waiting } from "@/pages/first-run/Nudge";
import { AwsOnBox } from "@/pages/setup/AwsOnBox";
import { SetupFrame, SetupHeader } from "@/pages/setup/SetupFrame";
import { ReadProblem } from "@/components/blocks/tool-read";
import { accountFirst, useOrder } from "@/pages/setup/order/state";
import { useSignInChoice } from "@/pages/sign-in/state";
import { isNewPage } from "@/pages/sign-in/new-account";
import { AwayBar } from "@/shell/AwayBar";
import { PageBoundary } from "@/shell/ErrorBoundary";
import { PasteLimit } from "@/shell/PasteLimit";
import { MeProblem } from "@/shell/MeProblem";
import { Shell } from "@/shell/Shell";
import { SignedIn, SignInPrompt } from "@/shell/SignInPrompt";
import { ToastProvider } from "@/shell/toast";

// The console's web app: which page stands at which address, and what is around all of them (the server's answers kept for a while, messages, the frame with the menu).

const PluginPage = lazy(() => pageCode(() => import("@/pages/Plugin"), "Plugin").then((m) => ({ default: m.PluginPage })));
const OwnPage = lazy(() => pageCode(() => import("@/pages/OwnPage"), "OwnPage").then((m) => ({ default: m.OwnPage })));
const AgentPage = lazy(() => pageCode(() => import("@/pages/Agent"), "Agent").then((m) => ({ default: m.AgentPage })));
const ServicesPage = lazy(() => pageCode(() => import("@/pages/Services"), "Services").then((m) => ({ default: m.ServicesPage })));
const PluginSettingsPage = lazy(() => pageCode(() => import("@/pages/PluginSettings"), "PluginSettings").then((m) => ({ default: m.PluginSettingsPage })));
const PickPage = lazy(() => pageCode(() => import("@/pages/setup-screens/PickPage"), "setup-screens/PickPage").then((m) => ({ default: m.PickPage })));
const ManageManyPage = lazy(() => pageCode(() => import("@/pages/manage-many/ManageMany"), "manage-many/ManageMany").then((m) => ({ default: m.ManageManyPage })));
const StepScreenPage = lazy(() => pageCode(() => import("@/pages/StepScreen"), "StepScreen").then((m) => ({ default: m.StepScreenPage })));
const WhySlowPage = lazy(() => pageCode(() => import("@/pages/slow/WhySlow"), "slow/WhySlow").then((m) => ({ default: m.WhySlowPage })));
const HoursPage = lazy(() => pageCode(() => import("@/pages/busy-hours/HoursPage"), "busy-hours/HoursPage").then((m) => ({ default: m.HoursPage })));
const SlowQueriesPage = lazy(() => pageCode(() => import("@/pages/slow/WhySlow"), "slow/WhySlow").then((m) => ({ default: m.SlowQueriesPage })));
const WeekPage = lazy(() => pageCode(() => import("@/pages/week/WeekPage"), "week/WeekPage").then((m) => ({ default: m.WeekPage })));
const TagsPage = lazy(() => pageCode(() => import("@/pages/Tags"), "Tags").then((m) => ({ default: m.TagsPage })));
const AppearancePage = lazy(() => pageCode(() => import("@/pages/Appearance"), "Appearance").then((m) => ({ default: m.AppearancePage })));
const SignInPage = lazy(() => pageCode(() => import("@/pages/sign-in/SignIn"), "sign-in/SignIn").then((m) => ({ default: m.SignInPage })));
const SignInSetupPage = lazy(() => pageCode(() => import("@/pages/sign-in/Setup"), "sign-in/Setup").then((m) => ({ default: m.SignInSetupPage })));
const NewAccountPage = lazy(() => pageCode(() => import("@/pages/sign-in/NewAccount"), "sign-in/NewAccount").then((m) => ({ default: m.NewAccountPage })));
const BackFromNewAccount = lazy(() => pageCode(() => import("@/pages/sign-in/NewAccount"), "sign-in/NewAccount").then((m) => ({ default: m.BackFromNewAccount })));
const ChoosePage = lazy(() => pageCode(() => import("@/pages/sign-in/Choose"), "sign-in/Choose").then((m) => ({ default: m.ChoosePage })));
const PeoplePage = lazy(() => pageCode(() => import("@/pages/people/People"), "people/People").then((m) => ({ default: m.PeoplePage })));
const UpdatesPage = lazy(() => pageCode(() => import("@/pages/Updates"), "Updates").then((m) => ({ default: m.UpdatesPage })));
const TellMePage = lazy(() => pageCode(() => import("@/pages/tell-me/TellMe"), "tell-me/TellMe").then((m) => ({ default: m.TellMePage })));
const TellKindsPage = lazy(() => pageCode(() => import("@/pages/tell-me/TellMe"), "tell-me/TellMe").then((m) => ({ default: m.KindsPage })));
const TellSentPage = lazy(() => pageCode(() => import("@/pages/tell-me/TellMe"), "tell-me/TellMe").then((m) => ({ default: m.SentPage })));
const ToolPage = lazy(() => pageCode(() => import("@/pages/tool-page/ToolPage"), "tool-page/ToolPage").then((m) => ({ default: m.ToolPage })));
const ToolSetup = lazy(() => pageCode(() => import("@/pages/tool-page/ToolSetup"), "tool-page/ToolSetup").then((m) => ({ default: m.ToolSetup })));
const FirstRunPage = lazy(() => pageCode(() => import("@/pages/first-run/FirstRun"), "first-run/FirstRun").then((m) => ({ default: m.FirstRunPage })));
const SetupOrder = lazy(() => pageCode(() => import("@/pages/setup/order/SetupOrder"), "setup/order/SetupOrder").then((m) => ({ default: m.SetupOrder })));
const AwsConnectionPage = lazy(() => pageCode(() => import("@/pages/AwsConnection"), "AwsConnection").then((m) => ({ default: m.AwsConnectionPage })));
const BudgetPage = lazy(() => pageCode(() => import("@/pages/Budget"), "Budget").then((m) => ({ default: m.BudgetPage })));
const BudgetPages = lazy(() => pageCode(() => import("@/pages/setup/budget/BudgetPages"), "setup/budget/BudgetPages").then((m) => ({ default: m.BudgetPages })));
const NamingPage = lazy(() => pageCode(() => import("@/pages/Naming"), "Naming").then((m) => ({ default: m.NamingPage })));

/** A page whose code is fetched when first opened. Each has its own Suspense (by key): with one around them all, the router
 *  kept the page just left on the screen until the new one's code was there, so on a slow line a press in the menu seemed to
 *  do nothing. */
const loaded = (key: string, page: ReactNode) => <Suspense key={key} fallback={<Loading what="the page" />}><OwnAddress>{page}</OwnAddress></Suspense>;

/** Every address is a page of its own. The router keeps one page for /p/lamps/lamps and /p/queue/now, so on Back an open form or card
 *  stayed over the other tool's page, and its plan would have gone to that tool. */
function OwnAddress({ children }: { children: ReactNode }) {
  return <Fragment key={useLocation().pathname}>{children}</Fragment>;
}

/** An address that is no page of the console: says so, with ways on. */
function NotFound() {
  return <Card><h1 className="page-title text-title">Not here</h1><p className="mt-2 text-muted">This address is not a page of the console. The link may be old or cut short.</p><WaysOn /></Card>;
}

/** Every address of the console and its page. What a person may open is decided by the server; here only the way is chosen, so nobody lands on a page that will refuse them. */
export function Routed() {
  const me = useMe().data;
  const awsPage = me?.aws_disconnect_page === true || me?.aws_address === true;
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<><AwsOnBox className="mb-4" /><Home /></>} />
        {/* The Weekly summary and the lists behind it: opened from a line on Home, in no menu. */}
        <Route path="/week/:list?" element={loaded("WeekPage", <WeekPage />)} />
        <Route path="/services" element={loaded("ServicesPage", <ServicesPage />)} />
        {/* Settings > Tags: the shared tag rules every Tidewater tool reads (console team). */}
        <Route path="/settings/tags" element={loaded("TagsPage", <TagsPage />)} />
        {/* Settings > Naming: the shared naming patterns every Tidewater tool reads (console team). */}
        <Route path="/settings/naming" element={loaded("NamingPage", <NamingPage />)} />
        {/* Settings > Sign-in: the authenticator app and AWS IAM Identity Center (console team, not in sample mode). */}
        <Route path="/settings/sign-in" element={loaded("SignInPage", <SignInPage />)} />
        {/* Settings > People: the AWS group for admins and who is in it, with the pages under it (console team). */}
        <Route path="/settings/people/*" element={loaded("PeoplePage", <PeoplePage />)} />
        {/* Settings > Updates: the newer release set, the channel and the daily check (console team). */}
        <Route path="/settings/updates" element={loaded("UpdatesPage", <UpdatesPage />)} />
        {/* Settings > Tell me: a message when something needs you. Made-up data in the sample; a real console says it is not there yet. */}
        <Route path="/settings/tell-me" element={loaded("TellMePage", <TellMePage />)} />
        <Route path="/settings/tell-me/kinds" element={loaded("TellKindsPage", <TellKindsPage />)} />
        <Route path="/settings/tell-me/sent" element={loaded("TellSentPage", <TellSentPage />)} />
        {/* Settings > AWS connection: where the team signs in to AWS, and each tool that connects to AWS, with its own Disconnect (console
            team). In sample mode with the console's setting off, Settings has no entry for it and the address is "Not here". */}
        {awsPage && <Route path="/settings/aws" element={loaded("AwsConnectionPage", <AwsConnectionPage />)} />}
        {/* Settings > Budget: the monthly budget (console team). "Not here" in the sample. */}
        <Route path="/settings/budget" element={loaded("BudgetPage", <BudgetPage notHere={<NotFound />} />)} />
        {/* Settings > Appearance: the theme for this browser (everyone). */}
        <Route path="/settings/appearance" element={loaded("AppearancePage", <AppearancePage />)} />
        {/* Settings > a tool: its setup, drawn from its manifest's settings, saved through its /v1/settings. */}
        <Route path="/settings/tools/:plugin" element={loaded("PluginSettingsPage", <PluginSettingsPage />)} />
        {/* The last question of a tool's setup: which one to look after. */}
        <Route path="/settings/tools/:plugin/pick" element={loaded("PickPage", <PickPage />)} />
        {/* Settings > a tool > managing some or all of what is in AWS already: the list, the form, Check and the result. */}
        <Route path="/settings/tools/:plugin/manage/*" element={loaded("ManageManyPage", <ManageManyPage />)} />
        {/* Settings > a tool > everyone's queries: the one step somebody does outside the console, with its line to copy and a check. */}
        <Route path="/settings/tools/:plugin/queries" element={loaded("StepScreenPage", <StepScreenPage />)} />
        {/* A plug-in's tab (console plug-ins contract v1): its page as data, drawn with the console's parts. */}
        <Route path="/p/:plugin/:tab" element={<AwayTab>{loaded("PluginPage", <PluginPage />)}</AwayTab>} />
        {/* A tool's Queries tab > why it is slow today, and the queries that took longest. */}
        <Route path="/p/:plugin/:tab/slow" element={<AwayTab>{loaded("WhySlowPage", <WhySlowPage />)}</AwayTab>} />
        <Route path="/p/:plugin/:tab/week/hours" element={<AwayTab>{loaded("HoursPage", <HoursPage />)}</AwayTab>} />
        <Route path="/p/:plugin/:tab/slow/queries" element={<AwayTab>{loaded("SlowQueriesPage", <SlowQueriesPage />)}</AwayTab>} />
        {/* One of its pages that is no tab and too much for a card: the tool's address stands behind /at/ (lib/own-page.ts). */}
        <Route path="/p/:plugin/:tab/at/*" element={<AwayTab>{loaded("OwnPage", <OwnPage />)}</AwayTab>} />
        {/* A tool's own page before it is on, and its setup in seven steps (docs/console-plugins.md section 5). */}
        <Route path="/tools/:tool" element={loaded("ToolPage", <ToolPage />)} />
        <Route path="/tools/:tool/setup" element={loaded("ToolSetup", <ToolSetup />)} />
        {/* The agent page template: any agent a tool reports, with Peek at a running run. */}
        <Route path="/agents/:plugin/:agent" element={loaded("AgentPage", <AgentPage />)} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Shell>
  );
}

/** The browser tab's title while the sign-in part of the setup is fetched and shown. */
const SetupTitle = () => { useWindowTitle("Set up AWS sign-in"); return null; };

/** The sign-in part of the setup, /sign-in/<page>: outside the menu, with a frame of its own (pages/setup/SetupFrame.tsx). A sign-in that
 *  ends, here or in another tab, and a console that does not answer are said as everywhere. */
function SignInPart() {
  const me = useMe();
  useFirstSetup();   // nobody is moved from here; what this browser remembers of the setup is kept true
  useEffect(() => onTabEvent((ev) => { if (ev.kind === "signout") signedOutInOtherTab(); }), []);
  const order = useOrder(), page = useLocation().pathname, first = useSignInChoice(false).data?.first_setup === true;
  if (me.isError && !me.data) return <main className="p-6"><MeProblem error={me.error} kept={false} again={me.refetch} asking={me.isFetching} /></main>;
  // In the first setup, AWS sign-in is set up only once the account is chosen: before that, the page where the setup stands.
  if (!order.ready) return <Waiting />;
  if (order.error && first) return <main className="p-6"><ReadProblem error={order.error} again={order.again} asking={false} /></main>;
  if (order.open && !order.choices?.signin_fixed && accountFirst(order) && !["/sign-in/choose", "/sign-in/new-account", "/sign-in/new"].includes(page)) return <Navigate to="/first-run" replace />;
  return (
    <>
      <Routes>
        <Route path="/sign-in/choose" element={loaded("ChoosePage", <ChoosePage />)} />
        {/* AWS's link from a new account: on to where the person was. */}
        <Route path="/sign-in/new-account" element={<main className="p-6">{loaded("BackFromNewAccount", <BackFromNewAccount />)}</main>} />
        {/* The title first, so a page that sets one of its own wins. */}
        <Route path="/sign-in/:page/:step?" element={<SetupFrame><SetupTitle />{loaded("SignInSetupPage", <SignInSetupPage />)}</SetupFrame>} />
        <Route path="*" element={<main className="p-6"><NotFound /></main>} />
      </Routes>
      <AwayBar />
      <SignInPrompt person={me.data?.person?.id} bare={false} wasAway={!!me.data && noAnswer(me.error)} />
    </>
  );
}

/** Every other page. While the first setup is still to do, an admin is taken there from all of them, unless they pressed "Skip for now". */
function Inside() {
  const { gate, over, left } = useFirstSetup();
  const where = useLocation().pathname;
  if (gate === "wait") return <Waiting />;
  if (gate === "go") return <ToSignInPart />;
  // The first run's steps have a frame of their own: a progress list and the current step (docs/tool-steps.md).
  // "Look around with example data" (web/later/example) is not in the console yet, so /example is an unknown page like any other.
  // The steps of the first setup stay on top of it: this list belongs to the last.
  // In the first setup everything is chosen and confirmed first (setup/order/); then the tools have short pages of their own (setup/tools/ToolsPart.tsx).
  if (where === "/first-run") return loaded("SetupOrder", <SetupOrder today={<div className="flex min-h-screen flex-col"><SetupHeader at="manage" home={"/" + LEFT} />{loaded("FirstRunPage", <FirstRunPage />)}</div>} />);
  // The optional monthly budget. One page of code for all its addresses, so what was typed is there on Back.
  if (/^\/setup\/budget(\/|$)/.test(where)) return <Suspense fallback={<SetupFrame at="manage"><Loading what="the page" /></SetupFrame>}><BudgetPages /></Suspense>;
  // A separate account made from the tools' pages: the same three pages as in the sign-in part, under "Connect to AWS".
  const page = where.replace(/^\/first-run\//, "");
  if (page !== where && isNewPage(page)) return <SetupFrame>{loaded("NewAccountPage", <NewAccountPage key={page} page={page} />)}</SetupFrame>;
  return <>{(over || left) && <FirstRunNudge />}<Routed /></>;
}

/** First the page AWS sent the person back to while another window of theirs waits: it is shown without a sign-in too, so nothing that asks who is there. */
const Framed = () => (useLocation().pathname === BACK ? <BackPage /> : <Everywhere />);

/** Every page in its frame, except the tab a person signed in again in while their page waits in another. */
function Everywhere() {
  const where = useLocation().pathname;
  if (where === "/signed-in") return <SignedIn />;
  // The frame with the menu says itself when a page in it fails (Shell.tsx); the pages without one have this.
  return <PageBoundary bare resetKey={where}>{where.startsWith("/sign-in/") ? <SignInPart /> : <Inside />}</PageBoundary>;
}

/** The whole web app. `client`: the store of the server's answers; a test brings its own. */
export default function App({ client }: { client?: QueryClient }) {
  const [qc] = useState(() => { startPlaces(); return client || newClient(); });
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <PasteLimit />
        <BrowserRouter basename="/app">
          <OneWindow><Framed /></OneWindow>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}
