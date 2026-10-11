import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AnalystRunCard } from "@/components/analyst/AnalystRunCard";
import { useLanguage } from "@/lib/i18n";
import { Trash2 } from "lucide-react";

import type { AnalystRun } from "@/components/analyst/AnalystRunCard";

export type { AnalystRun };

interface Props {
  runs: AnalystRun[] | undefined;
  openRun: string | null;
  onToggle: (id: string | null) => void;
  onRetry: (run: AnalystRun) => void;
  onDeleteRun: (id: string) => void;
  onClearAll: () => void;
  busy: boolean; // submission in-flight
}

/** History list + clear-all header. Deletion of individual runs is inside cards. */
export function AnalystHistorySection({
  runs,
  openRun,
  onToggle,
  onRetry,
  onDeleteRun,
  onClearAll,
  busy,
}: Props) {
  const { t } = useLanguage();
  const history = runs ?? [];

  return (
    <>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {t("History")}
          {runs !== undefined && history.length > 0 && (
            <Badge variant="secondary" className="ml-2 rounded-full px-2 py-0 text-[10px] font-normal">
              {history.length}
            </Badge>
          )}
        </h2>
        {history.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-label={t("Clear all analysis history")}
            onClick={onClearAll}
          >
            <Trash2 className="size-3.5" /> {t("Clear history")}
          </Button>
        )}
      </div>

      {runs === undefined && (
        <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
          {t("Loading…")}
        </p>
      )}
      {runs !== undefined && history.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t("No analyses yet — ask your first question above.")}
        </p>
      )}

      <div className="space-y-3">
        {history.map((run) => (
          <AnalystRunCard
            key={run._id}
            run={run}
            open={openRun === run._id}
            onToggle={() => onToggle(openRun === run._id ? null : run._id)}
            onRetry={onRetry}
            onDelete={() => onDeleteRun(run._id as string)}
            busy={busy}
          />
        ))}
      </div>
    </>
  );
}
