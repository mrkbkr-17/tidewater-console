import type { ReactNode, RefObject } from "react";
import { PageTitle } from "@/components/ui/page-title";

/** The page's title and its line, as on the setup's other pages. A page that a press brought starts at its top, with the keyboard at its title; a title
 *  that changes while the tools are being installed moves nobody. */
export const Head = ({ title, lead, at }: { title: string; lead?: ReactNode; at?: RefObject<HTMLHeadingElement | null> }) => <PageTitle title={title} lead={lead} at={at} eachTitle={false} />;
