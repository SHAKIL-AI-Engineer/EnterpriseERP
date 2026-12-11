import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Confidence, Severity } from "@/lib/services/compliance";

const severityClass: Record<Severity, string> = {
  Critical: "border-destructive/30 bg-destructive/10 text-destructive",
  High: "border-orange-300 bg-orange-100 text-orange-800 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-300",
  Medium: "border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300",
  Low: "border-sky-300 bg-sky-100 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300",
};

const confidenceClass: Record<Confidence, string> = {
  Confirmed: "border-destructive/30 bg-destructive/10 text-destructive",
  Indicative: "border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300",
  InsufficientData: "border-border bg-muted text-muted-foreground",
};

export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-semibold", severityClass[severity], className)}>
      {severity}
    </Badge>
  );
}

export function ConfidenceBadge({ confidence, className }: { confidence: Confidence; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-semibold", confidenceClass[confidence], className)}>
      {confidence === "InsufficientData" ? "Insufficient data" : confidence}
    </Badge>
  );
}

export function severityOrder(severity: Severity): number {
  return { Critical: 0, High: 1, Medium: 2, Low: 3 }[severity];
}

export function ConfidenceNote() {
  return (
    <p className="text-xs text-muted-foreground">
      A warning is only a <span className="font-semibold text-foreground">confirmed violation</span> when the
      data is complete and the rule threshold is verified and published. Indicative and insufficient-data
      warnings are not confirmed violations.
    </p>
  );
}
