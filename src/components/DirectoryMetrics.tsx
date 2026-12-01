import type { LucideIcon } from "lucide-react";

type Metric = {
  label: string;
  icon: LucideIcon;
  tone?: string;
  testId?: string;
} & (
  | { count: number | null | undefined; share?: boolean }
  | { amounts: readonly string[] | undefined }
);

export function DirectoryMetrics({
  metrics,
  locale,
  total,
}: {
  metrics: Metric[];
  locale: string;
  total?: number | null;
}) {
  const numberFormat = new Intl.NumberFormat(locale);
  const percentFormat = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  });

  return (
    <dl
      className={`grid grid-cols-2 gap-3 ${metrics.length === 3 ? "sm:grid-cols-3" : "lg:grid-cols-4"}`}
    >
      {metrics.map(
        (metric) => {
          const { label, icon: Icon, tone = "bg-primary/10 text-primary" } = metric;
          const count = "count" in metric ? metric.count : undefined;
          return (
          <div
            key={label}
            className="flex min-w-0 items-center gap-2.5 card-flat card-glow rounded-xl border bg-card p-3 sm:gap-3 sm:p-4"
          >
            <span
              className={`grid size-8 shrink-0 place-items-center rounded-full sm:size-10 ${tone}`}
            >
              <Icon className="size-4 sm:size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <dt className="text-xs font-medium text-muted-foreground first-letter:uppercase sm:text-sm">
                {label}
              </dt>
              <dd data-testid={metric.testId} className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                {"amounts" in metric ? (
                  <span className="min-w-0 break-words text-base font-semibold sm:text-lg">
                    {(metric.amounts?.length ? metric.amounts : ["—"]).map((amount) => (
                      <bdi className="block" key={amount}>{amount}</bdi>
                    ))}
                  </span>
                ) : (
                  <span className="text-xl font-semibold sm:text-2xl">
                    {count == null ? "—" : numberFormat.format(count)}
                  </span>
                )}
                {"share" in metric && metric.share && count != null && total != null && total > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {percentFormat.format(count / total)}
                  </span>
                )}
              </dd>
            </div>
          </div>
          );
        },
      )}
    </dl>
  );
}
