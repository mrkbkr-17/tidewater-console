import * as React from "react";
import { cn } from "@/lib/utils";

// The only container style: white panel, 14 px radius, 1 px border, faint shadow (none in dark), no divider under the title.
export function Card({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn("rounded-card border border-line bg-panel p-4 shadow-[var(--shadow)] sm:p-[18px]", className)}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  // Card titles are small uppercase labels.
  return <h2 className={cn("card-label", className)} {...props} />;
}
