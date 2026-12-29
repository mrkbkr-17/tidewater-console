import { useEffect, useRef, useState } from "react";

// A search box that asks once the typing stops, not at every letter. Used by the lists of the Catalog and of Costs.

/** How long nothing is typed before the search starts, in milliseconds. */
const STOPS = 250;

/** What is typed as it is asked: without spaces around it, and with a space for a tab or another letter that can't be seen (pasted from a sheet, say). */
const asAsked = (typed: string) => typed.replace(/\p{Cc}/gu, " ").trim();

/** What is typed in a search box, and the same words once the typing stops: one search, not one for each letter. */
export function useTyped(first: string): [string, (v: string) => void, string] {
  const [typed, setTyped] = useState(first), [q, setQ] = useState(first);
  useEffect(() => { const t = setTimeout(() => setQ(asAsked(typed)), STOPS); return () => clearTimeout(t); }, [typed]);
  return [typed, setTyped, q];
}

/** The same for a search that stands in the page's address. `q`: the words in the address now; `search`: puts new ones there. Only words that came another
 *  way (Back, a link) go into the box. The third answer empties the box without a search, for a button that clears more than the words. */
export function useTypedSearch(q: string, search: (q: string) => void): [typed: string, setTyped: (v: string) => void, empty: () => void] {
  const [typed, setTyped] = useState(q);
  /** The words this box itself put in the address. */
  const own = useRef(q);
  // The newest one: a filter pressed while the search waits has changed the address, and a search made before that would take the filter away again.
  const newest = useRef(search);
  newest.current = search;
  useEffect(() => { if (q !== own.current) { own.current = q; setTyped(q); } }, [q]);
  useEffect(() => {
    const words = asAsked(typed);
    if (words === own.current) return;
    const t = setTimeout(() => { own.current = words; newest.current(words); }, STOPS);
    return () => clearTimeout(t);
  }, [typed]);
  return [typed, setTyped, () => { own.current = ""; setTyped(""); }];
}
