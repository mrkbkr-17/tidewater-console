import { createContext, useContext, type HTMLAttributes } from "react";

/** The level of a card's own title: 2 on a page (under its h1), 3 in a pop-up card (under the card's title). */
export const HeadingLevel = createContext<2 | 3>(2);

/** A title inside a page or a pop-up card, at the level a screen reader expects there. */
export function SubHead(props: HTMLAttributes<HTMLHeadingElement>) {
  const H = useContext(HeadingLevel) === 3 ? "h3" : "h2";
  return <H {...props} />;
}
