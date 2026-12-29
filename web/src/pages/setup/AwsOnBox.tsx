import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

// The box that says once that AWS sign-in is on.

/** Its words; the line also stands on the last page of the setup (end.ts). */
export const AWS_ON = { title: "AWS is now your normal sign-in", line: "Keep the admin password safe. You need it if AWS sign-in stops working." };

/** Right after AWS sign-in was turned on: said once, on top of the page that comes next (router state { awsOn: true }). It goes away
 *  with the page after that. /first-run keeps one address for all its pages, so a new title there counts as a new page. */
export function AwsOnBox({ className }: { className?: string }) {
  const here = useLocation();
  const go = useNavigate();
  const [on, setOn] = useState((here.state as { awsOn?: boolean } | null)?.awsOn === true);
  // Taken out of the browser's history, so Back or a reload does not say it again.
  useEffect(() => { if (on) go({ pathname: here.pathname, search: here.search, hash: here.hash }, { replace: true, state: null }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!on) return;
    const title = () => document.querySelector("h1")?.textContent ?? "";
    let first = title();
    const watch = new MutationObserver(() => {
      const now = title();
      if (!first) first = now; else if (now && now !== first) setOn(false);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [on]);
  if (!on) return null;
  return (
    <div className={className}>
      <div role="status" className="rounded-tile bg-ok-soft px-4 py-3 text-ok"><b className="block font-semibold">{AWS_ON.title}</b>{AWS_ON.line}</div>
    </div>
  );
}
