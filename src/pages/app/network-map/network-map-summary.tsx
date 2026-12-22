export function ImpactMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-1.5">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold tabular-nums text-foreground">{value}</span>
    </div>
  );
}

export function SummaryItem({ label, value, tone = "neutral" }: { label: string; value: number; tone?: "neutral" | "good" | "warn" }) {
  const valueClass = tone === "good" ? "text-emerald-700 dark:text-emerald-300" : tone === "warn" ? "text-amber-700 dark:text-amber-300" : "text-foreground";
  return <span className="inline-flex items-baseline gap-1.5"><strong className={`font-semibold tabular-nums ${valueClass}`}>{value.toLocaleString()}</strong><span>{label}</span></span>;
}
