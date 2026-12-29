import type { ReactNode } from "react";
import { Navigate, useParams } from "react-router-dom";
import { tabPath, usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";

// Tabs that come and go: a link kept from when a tab was there still leads somewhere.

/** An address of a tab the tool does not show now, or of a page under it, opens the first tab that does (contract section 5, "Tabs that come and go"). */
export function AwayTab({ children }: { children: ReactNode }) {
  const { plugin = "", tab = "" } = useParams();
  const info = usePlugins(useMe().data).data?.plugins.find((p) => p.id === plugin), first = info?.tabs[0];
  return first && first.key !== tab && info.away?.includes(tab) ? <Navigate to={tabPath(info.id, first.key)} replace /> : <>{children}</>;
}
