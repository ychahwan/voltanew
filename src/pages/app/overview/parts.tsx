import { fmtMoney } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { CheckCircle2, Users } from "lucide-react";
import { useLanguage } from "@/lib/i18n";

export function ChartDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="size-2 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}

export function PaymentMethodBreakdown({
  totals,
  currency,
  labels,
}: {
  totals: { cash: number; transfer: number };
  currency: string;
  labels: { cash: string; transfer: string };
}) {
  const total = totals.cash + totals.transfer;
  const methods = [
    { key: "cash", amount: totals.cash, color: "var(--chart-1)" },
    { key: "transfer", amount: totals.transfer, color: "var(--chart-2)" },
  ] as const;

  return (
    <ul
      className="space-y-5 py-2"
      aria-label={`${labels.cash}, ${labels.transfer}`}
    >
      {methods.filter((method) => method.amount > 0).map((method) => {
        const percent = (method.amount / total) * 100;
        return (
          <li key={method.key} className="min-w-0 space-y-2">
            <div className="flex min-w-0 items-center justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2 font-medium">
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: method.color }}
                />
                <span className="truncate">{labels[method.key]}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {Math.round(percent)}%
                </span>
              </span>
              <span className="shrink-0 text-right font-medium tabular-nums">
                {fmtMoney(method.amount, currency)}
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label={`${labels[method.key]} ${Math.round(percent)}%`}
            >
              <div
                className="h-full rounded-full"
                style={{ width: `${percent}%`, background: method.color }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function OutcomeRow({
  icon: Icon,
  tone,
  label,
  value,
  total,
}: {
  icon: typeof CheckCircle2;
  tone: string;
  label: string;
  value: number;
  total: number;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="flex items-center gap-2 text-muted-foreground">
        <Icon className={`size-4 ${tone}`} />
        {label}
      </span>
      <span className="font-medium tabular-nums">
        {value}
        <span className="ml-1 text-xs text-muted-foreground">
          ({Math.round((value / total) * 100)}%)
        </span>
      </span>
    </div>
  );
}

export function ChartSkeleton() {
  const { t } = useLanguage();
  return (
    <div className="flex h-[220px] items-center justify-center rounded-xl border border-dashed border-border">
      <p className="text-sm text-muted-foreground">{t("Loading charts…")}</p>
    </div>
  );
}

export function MetricCard({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card className="card-layered min-h-[132px] rounded-2xl">
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium leading-5 text-muted-foreground">{label}</p>
          <Icon className="size-4 text-muted-foreground" />
        </div>
        <p className="mt-1.5 break-words text-xl font-semibold leading-tight tracking-tight tabular-nums sm:text-2xl">
          {value}
        </p>
        {sub && <p className="mt-1 text-xs leading-4 text-muted-foreground">{sub}</p>}
      </CardContent>
    </Card>
  );
}
