/** The heads on a help card. In a file of their own, with no imports: the help texts need them while the pages are still loading, and help-card.tsx
 *  is by then half loaded when a page of AWS's connection is what asked for it first. */
export const HELP_HEADS = { see: "What you should see", different: "If it looks different", good: "Good to know" } as const;
