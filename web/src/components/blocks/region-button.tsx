import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { regionPath } from "@/lib/region-place";

/** To the tool's region in Settings. Only for a tool that has settings. */
export function RegionButton({ plugin, label, variant, className }: { plugin: string; label: string; variant?: "primary" | "ghost"; className?: string }) {
  const me = useMe().data, has = usePlugins(me).data?.plugins.some((p) => p.id === plugin && p.settings);
  return has ? <Button asChild variant={variant} className={className}><Link to={regionPath(plugin)}>{label}</Link></Button> : null;
}
