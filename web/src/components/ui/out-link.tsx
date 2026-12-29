import type { ComponentProps, MouseEvent } from "react";
import { isAws, leave } from "@/lib/aws-window";

/** A link to a page outside Tidewater. AWS's open in a window of their own (lib/aws-window.ts), all others in a new tab; Tidewater's page
 *  stays. It is a real link, so a middle click, Ctrl or ⌘ with a click, a long press and "Copy link" work as everywhere, and where the browser
 *  opens no window it opens the tab that the link names. */
export function OutLink({ href, onClick, ...rest }: Omit<ComponentProps<"a">, "target" | "rel"> & { href: string }) {
  const open = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !isAws(href)) return;
    const to = leave.tab();
    if (!to) return;
    e.preventDefault();
    to.to(href);
  };
  return <a {...rest} href={href} target="_blank" rel="noopener noreferrer" onClick={open} />;
}

const HELD_BACK = "Your browser didn’t open a new window. Nothing has happened in AWS. Open AWS with this link:";
/** AWS's address itself, for when a button's window was held back: a press on it opens the page beside this one. */
export const AwsAddress = ({ url }: { url: string }) => (
  <p role="status" className="mt-2 text-caption">{HELD_BACK} <OutLink href={url} className="text-accent underline [overflow-wrap:anywhere]">{url}</OutLink></p>
);
