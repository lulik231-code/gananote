import { Check, Clock, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

export type DevelopmentalStatus = "age-appropriate" | "needs-monitoring" | "significant-gap";

interface DevelopmentalStatusBadgeProps {
  status: DevelopmentalStatus;
  className?: string;
}

const statusConfig: Record<DevelopmentalStatus, {
  label: string;
  icon: typeof Check;
  badge: string;
  subtext?: string;
}> = {
  "age-appropriate": {
    label: "מתאים לגיל",
    icon: Check,
    badge: "bg-success/15 text-success border-success/30",
  },
  "needs-monitoring": {
    label: "דורש מעקב",
    icon: Clock,
    badge: "bg-warning/15 text-warning-foreground border-warning/30",
    subtext: "תזכורת אוטומטית בעוד 3 שבועות",
  },
  "significant-gap": {
    label: "פער משמעותי",
    icon: AlertTriangle,
    badge: "bg-destructive/15 text-destructive border-destructive/30",
  },
};

export const DevelopmentalStatusBadge = ({ status, className }: DevelopmentalStatusBadgeProps) => {
  const config = statusConfig[status];
  const Icon = config.icon;

  return (
    <div className={cn("inline-flex items-center gap-1.5", className)}>
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold transition-colors",
          config.badge
        )}
      >
        <Icon className="h-3 w-3" />
        {config.label}
      </span>
      {config.subtext && <span className="text-[10px] text-muted-foreground">{config.subtext}</span>}
    </div>
  );
};
