import { Badge } from "@/components/ui/badge";
import { useLanguage } from "@/lib/i18n";
import type { ToolCallEvidence } from "@/components/analyst/AnalystRunCard";
import { Calculator, Database, Gauge, Wrench } from "lucide-react";

const TOOL_ICONS: Record<string, typeof Database> = {
  overview: Gauge,
  insights: Database,
  queryData: Database,
  calculate: Calculator,
};

const TOOL_LABELS: Record<string, string> = {
  overview: "Overview snapshot",
  insights: "Health report",
  queryData: "Data query",
  calculate: "Calculation",
};

/** Evidence list: named tool + human summary row per call (stable keys by position+content). */
export function EvidencePanel({ toolCalls }: { toolCalls: ToolCallEvidence[] }) {
  const { t } = useLanguage();
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-muted-foreground">{t("Evidence — tool calls")}</p>
      <ul className="space-y-1">
        {toolCalls.map((tc, i) => {
          const Icon = TOOL_ICONS[tc.tool] ?? Wrench;
          // Stable-enough key: index + tool + short input hash content.
          const key = `${i}-${tc.tool}-${tc.input.slice(0, 24)}`;
          return (
            <li key={key} className="flex items-center gap-2 text-xs text-muted-foreground">
              <Icon className="size-3.5 shrink-0" />
              <Badge variant="secondary" className="rounded-full px-2 py-0 text-[10px]">
                {t(TOOL_LABELS[tc.tool] ?? tc.tool)}
              </Badge>
              <span className="truncate">{tc.summary}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
