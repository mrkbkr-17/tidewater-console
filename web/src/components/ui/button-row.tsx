import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const PHONE = {
  /** They fill the line. */
  fill: "max-md:[&>*]:flex-[1_1_auto]",
  /** They fill it too, and of three the first has a line of its own, so "Back" always stands beside another one. */
  pair: "max-md:[&>*]:min-h-[44px] max-md:[&>*]:flex-auto max-md:[&>*:first-child:nth-last-child(3)]:basis-full",
  /** On a phone they fill the line under a card, each as wide as its words ask. */
  card: "max-sm:[&>*]:flex-auto",
  /** The same, all of one width: for two short ones, as Cancel and Save. */
  even: "max-sm:[&>*]:flex-1",
};

/** The buttons at the end of a page or a card. `phone`: how they stand on a narrow screen; without it as anywhere. `end`: at the right, as under a card. */
export const ButtonRow = ({ phone, end, className, children }: { phone?: keyof typeof PHONE; end?: boolean; className?: string; children: ReactNode }) => (
  <div className={cn("flex flex-wrap gap-2", end && "justify-end", phone && PHONE[phone], className)}>{children}</div>
);
