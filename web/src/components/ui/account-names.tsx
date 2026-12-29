import { Children, cloneElement, Fragment, isValidElement, type ReactElement, type ReactNode } from "react";

// The one place that makes the names of the setup's two AWS accounts bold in running text, so nobody takes one for the other.
// The frames that draw leads, step lines, notes and folds use it; a page writes its sentence plain. Not for titles, labels and
// buttons, which have a weight of their own.

/** The two names, as they stand in a sentence. */
const NAMES = /(main AWS account|Tidewater AWS account)(?!\w)/;
/** What only holds text: a sentence is often in one of these for its color, or beside an account number. Anything else draws its own words. */
const HOLDS_TEXT: readonly unknown[] = [Fragment, "span", "p", "div"];

const inWords = (words: string): ReactNode => {
  const parts = words.split(NAMES);
  return parts.length === 1 ? words : <>{parts.map((w, n) => (n % 2 ? <b key={n} className="font-semibold text-fg">{w}</b> : w))}</>;
};

function draw(node: ReactNode): ReactNode {
  if (typeof node === "string") return inWords(node);
  if (Array.isArray(node)) return Children.map(node, draw);
  if (!isValidElement(node) || !HOLDS_TEXT.includes(node.type)) return node;
  const held = node as ReactElement<{ children?: ReactNode }>, inside = held.props.children;
  // Handed on one by one, as they were written, so React asks for no keys.
  return inside == null ? node : Array.isArray(inside) ? cloneElement(held, undefined, ...inside.map(draw)) : cloneElement(held, undefined, draw(inside));
}

/** A sentence, or a few with other parts between them, with the two names bold. */
export const AccountNames = ({ children }: { children: ReactNode }) => <>{draw(children)}</>;
