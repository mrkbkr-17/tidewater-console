import { Problem } from "@/components/blocks/page-head";
import { TryAgain, type Again } from "@/components/blocks/tool-read";
import { ApiError, signedOutElsewhere, signInAgain } from "@/lib/api";
import { ReloadButton } from "./ReloadButton";

/** Who is signed in could not be read: an ended sign-in (401) is not "could not reach". */
export function MeProblem({ error, kept, again, asking }: { error: unknown; kept: boolean; again: Again; asking: boolean }) {
  if (error instanceof ApiError && error.status === 401) {
    const out = signedOutElsewhere();
    return (
      <p role="status" className="text-warn">
        {out ? "You signed out of the console. " : "Your sign-in has ended. "}
        <a className="font-medium text-accent underline" href={signInAgain()}>Sign in again</a>
      </p>
    );
  }
  // No answer at all: could not reach. Any other failure says what the server said (a 500, a proxy's 502 read by
  // its code), not "could not reach".
  const reached = error instanceof ApiError && error.status !== 0;
  if (kept) return <div className="mb-4" data-testid="me-problem"><Problem tone="warn" error={error} /></div>;
  return (
    <div className="flex flex-col gap-3" data-testid="me-problem">
      <Problem error={reached ? error : new Error("The console could not reach its server. This page opens by itself once it answers.")}
        details={error instanceof ApiError ? error.details : undefined} />
      {reached ? <ReloadButton /> : <TryAgain again={again} asking={asking} />}
    </div>
  );
}
