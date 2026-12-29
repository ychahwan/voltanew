import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { useState } from "react";
import { toast } from "sonner";
import {
  Activity,
  ArrowRightLeft,
  Cable,
  History,
  LayoutList,
  Link2,
  Pencil,
  Plus,
  Trash2,
  UserRound,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DataTable,
  type Column,
} from "@/components/DataTable";
import { cn } from "@/lib/utils";
import { friendlyError } from "@/lib/auth-error";
import { useLanguage } from "@/lib/i18n";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type HistoryEvent = FunctionReturnType<typeof api.events.forEntity>[number];

const TYPE_META: Record<
  string,
  { icon: typeof Activity; classes: string; label: string }
> = {
  "cabinet.created": { icon: Plus, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Created" },
  "cabinet.updated": { icon: Pencil, classes: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300", label: "Updated" },
  "cabinet.removed": { icon: Trash2, classes: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300", label: "Removed" },
  "client.created": { icon: Plus, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Created" },
  "client.updated": { icon: Pencil, classes: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300", label: "Updated" },
  "client.status_changed": { icon: ArrowRightLeft, classes: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300", label: "Status" },
  "client.removed": { icon: Trash2, classes: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300", label: "Archived" },
  "client.portal_linked": { icon: UserRound, classes: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300", label: "Portal link" },
  "client.portal_unlinked": { icon: UserRound, classes: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400", label: "Portal unlink" },
  "client.history_cleared": { icon: Trash2, classes: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300", label: "History cleared" },
  "client.note_added": { icon: Plus, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Note added" },
  "client.note_updated": { icon: Pencil, classes: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300", label: "Note updated" },
  "client.note_deleted": { icon: Trash2, classes: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300", label: "Note deleted" },
  "cabinet.note_added": { icon: Plus, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Note added" },
  "cabinet.note_updated": { icon: Pencil, classes: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300", label: "Note updated" },
  "cabinet.note_deleted": { icon: Trash2, classes: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300", label: "Note deleted" },
  "cable.created": { icon: Plus, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Added" },
  "cable.updated": { icon: Pencil, classes: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300", label: "Updated" },
  "cable.removed": { icon: Trash2, classes: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300", label: "Removed" },
  "switch.created": { icon: Plus, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Added" },
  "switch.updated": { icon: Pencil, classes: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300", label: "Updated" },
  "switch.removed": { icon: Trash2, classes: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300", label: "Removed" },
  // Attach/detach mirrors (logged on the cabinet's timeline)
  "cabinet.cable_attached": { icon: Cable, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Cable attached" },
  "cabinet.cable_detached": { icon: Cable, classes: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400", label: "Cable detached" },
  "cabinet.switch_attached": { icon: Zap, classes: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300", label: "Switch attached" },
  "cabinet.switch_detached": { icon: Zap, classes: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400", label: "Switch detached" },
  // Client re-map mirrors (logged on the client's timeline)
  "client.cable_mapped": { icon: Link2, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Cable mapped" },
  "client.cable_unmapped": { icon: Link2, classes: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400", label: "Cable unmapped" },
  "client.switch_mapped": { icon: Link2, classes: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300", label: "Switch mapped" },
  "client.switch_unmapped": { icon: Link2, classes: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400", label: "Switch unmapped" },
  "internet.cable_created": { icon: Plus, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Added" },
  "internet.cable_updated": { icon: Pencil, classes: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300", label: "Updated" },
  "internet.cable_removed": { icon: Trash2, classes: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300", label: "Removed" },
  "internet.plan_changed": { icon: ArrowRightLeft, classes: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300", label: "Plan changed" },
  "cabinet.internet_cable_attached": { icon: Cable, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Internet cable attached" },
  "cabinet.internet_cable_detached": { icon: Cable, classes: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400", label: "Internet cable detached" },
  "client.internet_cable_mapped": { icon: Link2, classes: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300", label: "Internet cable mapped" },
  "client.internet_cable_unmapped": { icon: Link2, classes: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400", label: "Internet cable unmapped" },
};

function metaFor(type: string) {
  return (
    TYPE_META[type] ?? {
      icon: Activity,
      classes: "bg-muted text-muted-foreground",
      label: type.split(".").pop() ?? type,
    }
  );
}

function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}

interface HistoryTimelineProps {
  entity: FunctionArgs<typeof api.events.forEntity>["entity"];
  entityId: string;
  title?: string;
  className?: string;
  /** Admin-only: shows a "Delete history" button that wipes this entity's
   *  events without touching the entity itself. */
  canClear?: boolean;
}

/**
 * Audit history for one entity (cabinet / client / switch / cable).
 * Toggle between a vertical timeline and a sortable table.
 */
export function HistoryTimeline({
  entity,
  entityId,
  title = "History",
  className,
  canClear = false,
}: HistoryTimelineProps) {
  const { t } = useLanguage();
  const [view, setView] = useState<"timeline" | "table">("timeline");
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const events = useQuery(api.events.forEntity, { entity, entityId });
  const clearEntityHistory = useMutation(
    entity === "switches"
      ? api.network.clearSwitchHistory
      : entity === "clients"
        ? api.clients.clearHistory
        : api.cabinets.clearHistory,
  );

  const [clearing, setClearing] = useState(false);
  const clearHistory = async () => {
    setClearing(true);
    try {
      const res = await clearEntityHistory({ id: entityId });
      toast.success(t("Deleted {count} history entry(ies)", { count: res.removed }));
    } catch (e) {
      toast.error(friendlyError(e, t("Delete failed")));
    } finally {
      setClearing(false);
    }
  };

  const columns: Column<HistoryEvent>[] = [
    {
      key: "type",
      header: t("Event"),
      value: (e) => e.type,
      render: (e) => {
        const m = metaFor(e.type);
        return (
          <Badge className={cn("gap-1 border-0", m.classes)}>
            <m.icon className="size-3" /> {t(m.label)}
          </Badge>
        );
      },
    },
    {
      key: "summary",
      header: t("Details"),
      value: (e) => e.summary ?? "",
      render: (e) => <span className="text-sm">{e.summary ?? "—"}</span>,
    },
    {
      key: "actor",
      header: t("By"),
      value: (e) => e.actorName ?? "",
      render: (e) => (
        <span className="text-xs text-muted-foreground">
          {e.actorName ?? t("system")}
        </span>
      ),
    },
    {
      key: "at",
      header: t("When"),
      align: "right",
      value: (e) => e.at,
      render: (e) => (
        <span
          className="text-xs text-muted-foreground"
          title={new Date(e.at).toLocaleString()}
        >
          {timeAgo(e.at)}
        </span>
      ),
    },
  ];

  return (
    <>
    <Card className={className}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <History className="size-4 text-primary" /> {title}
          {events && (
            <Badge variant="secondary" className="ml-1 font-normal">
              {events.length}
            </Badge>
          )}
        </CardTitle>
        <div className="flex items-center gap-2">
          {canClear && (events?.length ?? 0) > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-destructive hover:text-destructive"
              disabled={clearing}
              onClick={() => setClearDialogOpen(true)}
              title={t("Delete history only (entity is kept)")}
            >
              <Trash2 className="size-3.5" /> {t("Delete history")}
            </Button>
          )}
          <div className="flex rounded-md border p-0.5">
            <Button
              variant={view === "timeline" ? "secondary" : "ghost"}
              size="sm"
              className="h-7 px-2"
              onClick={() => setView("timeline")}
              title={t("Timeline view")}
            >
              <Activity className="size-3.5" />
            </Button>
            <Button
              variant={view === "table" ? "secondary" : "ghost"}
              size="sm"
              className="h-7 px-2"
              onClick={() => setView("table")}
              title={t("Table view")}
            >
              <LayoutList className="size-3.5" />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {events === undefined ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t("Loading history…")}
          </p>
        ) : events.length === 0 ? (
          <p className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
            <History className="size-5" />
            {t("No changes recorded yet — edits, status changes and removals will appear here.")}
          </p>
        ) : view === "table" ? (
          <DataTable
            columns={columns}
            rows={events}
            rowKey={(e) => e._id}
            pageSize={8}
            searchable={false}
          />
        ) : (
          <ol className="relative space-y-0 border-l pl-0">
            {events.map((e) => {
              const m = metaFor(e.type);
              return (
                <li key={e._id} className="relative pb-5 pl-8 last:pb-0">
                  {/* Badge centered on the ol's border line; content padded
                      past it (pl-8) so labels never slide under the icon. */}
                  <span
                    className={cn(
                      "absolute -left-3 top-0 flex size-6 items-center justify-center rounded-full ring-4 ring-background",
                      m.classes,
                    )}
                  >
                    <m.icon className="size-3" />
                  </span>
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-medium">{t(m.label)}</span>
                    <span className="text-xs text-muted-foreground">
                      {timeAgo(e.at)} · {new Date(e.at).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {e.summary ?? e.type}
                  </p>
                  {e.actorName && (
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                      <UserRound className="size-3" /> {e.actorName}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
    <AlertDialog open={clearDialogOpen} onOpenChange={setClearDialogOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Delete this history?")}</AlertDialogTitle>
          <AlertDialogDescription>
            {entity === "clients"
              ? t("This removes only the client timeline. Asset history, readings, bills, payments, and the client remain.")
              : t("This permanently removes the visible history for this record. The action will be recorded.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={clearing}>{t("Cancel")}</AlertDialogCancel>
          <AlertDialogAction disabled={clearing} onClick={() => void clearHistory()}>
            {clearing ? t("Deleting…") : t("Delete history")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
