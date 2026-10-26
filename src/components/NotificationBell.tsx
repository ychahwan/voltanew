import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { useNavigate } from "react-router";
import { Bell, BellRing, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { useLanguage } from "@/lib/i18n";

type Notification = FunctionReturnType<typeof api.notifications.list>[number];
type MarkAllReadPage = FunctionReturnType<typeof api.notifications.markAllRead>;

const TYPE_ICON: Record<string, string> = {
  "task.assigned": "📌",
  "task.status": "🔄",
};

function timeAgo(
  ts: number,
  t: (k: string, v?: Record<string, string | number>) => string,
): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return t("just now");
  const m = Math.floor(s / 60);
  if (m < 60) return t("{count}m ago", { count: m });
  const h = Math.floor(m / 60);
  if (h < 24) return t("{count}h ago", { count: h });
  return t("{count}d ago", { count: Math.floor(h / 24) });
}

export function NotificationBell() {
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const { t } = useLanguage();
  const navigate = useNavigate();
  const notifications = useQuery(api.notifications.list, {});
  const unread = useQuery(api.notifications.unreadCount, {});

  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);

  const open = async (n: Notification) => {
    try {
      if (!n.readAt) await markRead({ id: n._id });
    } catch (e) {
      toast.error(friendlyError(e, t("Failed")));
    }
    if (n.link) navigate(n.link);
  };

  const count = unread ?? (notifications ?? []).filter((n) => !n.readAt).length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative size-9 shrink-0"
          title={t("Notifications")}
          aria-label={t("Notifications")}
        >
          {count > 0 ? (
            <BellRing className="size-4 text-primary" />
          ) : (
            <Bell className="size-4 text-muted-foreground" />
          )}
          {count > 0 && (
            <span className="absolute end-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-background bg-rose-500 px-1 text-[9px] font-bold leading-none text-white">
              {count > 9 ? "9+" : count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="bottom"
        sideOffset={8}
        collisionPadding={12}
        className="z-50 w-[calc(100vw-2rem)] max-w-80 p-0"
      >
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-semibold">{t("Notifications")}</p>
          {count > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 gap-1 text-xs text-muted-foreground"
              disabled={markingAllRead}
              onClick={async () => {
                setMarkingAllRead(true);
                try {
                  let cursor: string | null = null;
                  let isDone = false;
                  while (!isDone) {
                    const page: MarkAllReadPage = await markAllRead({
                      paginationOpts: { numItems: 100, cursor },
                    });
                    cursor = page.continueCursor;
                    isDone = page.isDone;
                  }
                } catch (e) {
                  toast.error(friendlyError(e, t("Failed")));
                } finally {
                  setMarkingAllRead(false);
                }
              }}
            >
              <CheckCheck className="size-3.5" />{" "}
              {markingAllRead ? t("Loading…") : t("Mark all read")}
            </Button>
          )}
        </div>
        <div className="max-h-80 overflow-y-auto">
          {!notifications ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              {t("Loading…")}
            </p>
          ) : notifications.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              {t("Nothing yet — you're all caught up.")}
            </p>
          ) : (
            notifications.map((n) => (
              <button
                key={n._id}
                onClick={() => open(n)}
                className={cn(
                  "flex w-full items-start gap-2.5 border-b px-3 py-2.5 text-left transition-colors last:border-b-0 hover:bg-accent",
                  !n.readAt && "bg-primary/5",
                )}
              >
                <span className="mt-0.5 text-sm" aria-hidden>
                  {TYPE_ICON[n.type] ?? "🔔"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        "truncate text-sm",
                        !n.readAt ? "font-semibold" : "font-medium",
                      )}
                    >
                      {n.title}
                    </span>
                    {!n.readAt && (
                      <span className="size-1.5 shrink-0 rounded-full bg-primary" />
                    )}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                    {n.body}
                  </span>
                  <span className="mt-1 block text-[10px] text-muted-foreground/70">
                    {timeAgo(n.createdAt, t)}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
