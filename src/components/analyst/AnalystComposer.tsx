import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ANALYSIS_LEVELS, SUGGESTED_PROMPTS } from "@/lib/analyst-semantic";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n";
import { ChevronDown, Loader2, Send, Sparkles } from "lucide-react";

const PROMPT_CATEGORY_LABELS: Record<string, string> = {
  overview: "Business health",
  payments: "Payment issues",
  collectors: "Collector performance",
  operators: "Operators & readings",
  expenses: "Cost analysis",
  consumption: "Consumption",
  network: "Network",
};

const PROMPT_CATEGORIES = [
  "overview",
  "payments",
  "collectors",
  "operators",
  "expenses",
  "consumption",
  "network",
] as const;

interface Props {
  question: string;
  onQuestionChange: (v: string) => void;
  level: string;
  onLevelChange: (v: string) => void;
  pending: boolean;
  onSubmit: () => void;
  /** Click fills the composer (runs only via Analyze / Enter). */
  onSelectPrompt: (prompt: string) => void;
  /** Explicit submit handler for suggestion "run now" affordance. */
  onPromptSubmit: (prompt: string) => void;
}

/**
 * Ask-the-analyst composer. Suggestions fill the composer for review
 * (editing then submitting is allowed); the Analyze button is the only
 * submission path besides Ctrl+Enter.
 */
export function AnalystComposer({
  question,
  onQuestionChange,
  level,
  onLevelChange,
  pending,
  onSubmit,
  onSelectPrompt,
  onPromptSubmit,
}: Props) {
  const { t } = useLanguage();

  // Static lists — compute groupings once at module scope; no per-render work.
  const featured = useMemo(
    () => SUGGESTED_PROMPTS.filter((p) => p.featured),
    [],
  );
  const morePrompts = useMemo(
    () => SUGGESTED_PROMPTS.filter((p) => !p.featured),
    [],
  );
  const grouped = useMemo(() => {
    const m = new Map<string, typeof morePrompts>();
    for (const category of PROMPT_CATEGORIES) {
      m.set(
        category,
        morePrompts.filter((p) => p.category === category),
      );
    }
    return m;
  }, [morePrompts]);

  const [showMore, setShowMore] = useState(false);

  return (
    <Card className="card-layered rounded-2xl">
      <CardHeader>
        <CardTitle className="text-base">{t("Ask the analyst")}</CardTitle>
        <CardDescription>
          {t("Every answer is grounded in queries against your tenant's data and stored in history below.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Textarea
          rows={3}
          value={question}
          onChange={(e) => onQuestionChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              if (!pending && question.trim()) onSubmit();
            }
          }}
          aria-label={t("Ask the analyst")}
          placeholder={t("Ask anything about your utility, or pick a suggestion below — e.g. Which zone collects worst and why?")}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Select value={level} onValueChange={onLevelChange}>
            <SelectTrigger className="w-56" aria-label={t("Analysis level")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">{t("Level: auto (agent decides)")}</SelectItem>
              {ANALYSIS_LEVELS.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {t(l.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button onClick={onSubmit} disabled={pending || !question.trim()}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            {pending ? t("Analyzing…") : t("Analyze")}
          </Button>
          <span className="text-xs text-muted-foreground">{t("Ctrl+Enter to submit")}</span>
        </div>

        {/* Featured suggestions — chip = fill composer for review/edit. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Sparkles className="size-3" />
            {t("Suggested prompts")}
          </span>
          {featured.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={pending}
              title={t(p.prompt)}
              aria-label={t("Use suggested question: {label}", { label: t(p.label) })}
              onClick={() => onSelectPrompt(p.prompt)}
              className="rounded-full border border-primary/30 bg-primary/5 px-3 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/15 disabled:opacity-50"
            >
              {t(p.label)}
            </button>
          ))}
          {/* Run-now affordance: hover/keyboard menu? Keep simple: a Run chip appears if composer matches */}
          {question.trim() && !pending && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              aria-label={t("Run analysis now")}
              onClick={() => onPromptSubmit(question)}
            >
              <Send className="mr-1 size-3" /> {t("Run now")}
            </Button>
          )}
        </div>

        {/* Remaining suggestions by category, collapsed. */}
        {morePrompts.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              aria-expanded={showMore}
            >
              <ChevronDown className={cn("size-3.5 transition-transform", showMore && "rotate-180")} />
              {t(showMore ? "Fewer suggestions" : "More suggestions")}
              <Badge variant="secondary" className="rounded-full px-1.5 py-0 text-[10px]">
                {morePrompts.length}
              </Badge>
            </button>
            {showMore && (
              <div className="mt-2 space-y-2 rounded-xl border bg-muted/20 p-3">
                {PROMPT_CATEGORIES.map((category) => {
                  const prompts = grouped.get(category) ?? [];
                  if (prompts.length === 0) return null;
                  return (
                    <div key={category} className="flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        <Sparkles className="size-3" />
                        {t(PROMPT_CATEGORY_LABELS[category] ?? category)}
                      </span>
                      {prompts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          disabled={pending}
                          title={t(p.prompt)}
                          aria-label={t("Use suggested question: {label}", { label: t(p.label) })}
                          onClick={() => onSelectPrompt(p.prompt)}
                          className="rounded-full border bg-background px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary disabled:opacity-50"
                        >
                          {t(p.label)}
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

