import { useState, useMemo } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { Cable, Link2, Search, Zap } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";

type CableRow = {
  _id: string;
  code: string;
  clientId: string;
  cabinetId: string;
  status: string;
  waived?: boolean;
};
type SwitchRow = {
  _id: string;
  code: string;
  type: string;
  clientId: string;
  cabinetId: string;
  status: string;
  waived?: boolean;
};

interface MapItemDialogProps {
  /** "cable" | "switch" | null (null = closed) */
  kind: "cable" | "switch" | null;
  /** Target client to map the item to */
  clientId: string;
  clientName: string;
  /** Full tenant cable list (from api.network.listTvCables) */
  cables: CableRow[];
  /** Full tenant switch list (from api.network.listSwitches) */
  switches: SwitchRow[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after a successful mapping */
  onDone?: () => void;
}

/**
 * Map an existing (currently linked to another client) cable or switch to the
 * selected client. Searchable list with current-owner info and warnings.
 */
// eslint-disable-next-line react-hooks/exhaustive-deps -- memo deps cover all inputs
export function MapItemDialog({
  kind,
  clientId,
  clientName,
  cables,
  switches,
  open,
  onOpenChange,
  onDone,
}: MapItemDialogProps) {
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const updateCable = useMutation(api.network.updateTvCable);
  const updateSwitch = useMutation(api.network.updateSwitch);

  const items = useMemo(() => {
    const list =
      kind === "cable"
        ? cables.map((c) => ({
            id: c._id,
            code: c.code,
            clientId: c.clientId as string | undefined,
            status: c.status,
            meta: "TV cable",
          }))
        : switches.map((s) => ({
            id: s._id,
            code: s.code,
            clientId: s.clientId as string | undefined,
            status: s.status,
            meta: s.type,
          }));
    // Exclude items already mapped to the target client
    const candidates = list.filter((i) => i.clientId !== clientId);
    const q = search.trim().toLowerCase();
    const filtered = q
      ? candidates.filter(
          (i) => i.code.toLowerCase().includes(q) || i.meta.toLowerCase().includes(q),
        )
      : candidates;
    return filtered.slice(0, 30);
  }, [kind, cables, switches, clientId, search]);

  const map = async (itemId: string, code: string) => {
    setBusyId(itemId);
    try {
      if (kind === "cable") {
        await updateCable({ id: itemId as any, clientId: clientId as any });
      } else if (kind === "switch") {
        await updateSwitch({ id: itemId as any, clientId: clientId as any });
      }
      toast.success(`${code} mapped to ${clientName}`);
      onDone?.();
      onOpenChange(false);
    } catch (e) {
      toast.error(friendlyError(e, "Mapping failed"));
    } finally {
      setBusyId(null);
    }
  };

  if (kind === null) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {kind === "cable" ? (
              <Cable className="size-5 text-sky-600 dark:text-sky-300" />
            ) : (
              <Zap className="size-5 text-amber-600 dark:text-amber-300" />
            )}
            Map existing {kind} to {clientName}
          </DialogTitle>
          <DialogDescription>
            Pick a {kind} currently linked to another client. Its ownership moves to{" "}
            {clientName}; future bills for it will be generated on this client.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search by ${kind} code${kind === "switch" ? " or type" : ""}…`}
            className="pl-8"
            autoFocus
          />
        </div>

        <ScrollArea className="h-64 rounded-md border">
          <div className="p-1">
            {items.length === 0 ? (
              <p className="p-4 text-center text-sm text-muted-foreground">
                No {kind}s found
                {search ? ` matching “${search}”` : ""}.
              </p>
            ) : (
              items.map((item) => {
                const owner =
                  item.clientId !== undefined &&
                  item.clientId !== clientId
                    ? "another client"
                    : "unassigned";
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => map(item.id, item.code)}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left hover:bg-muted disabled:opacity-50"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {kind === "cable" ? (
                        <Cable className="size-4 shrink-0 text-sky-600 dark:text-sky-300" />
                      ) : (
                        <Zap className="size-4 shrink-0 text-amber-600 dark:text-amber-300" />
                      )}
                      <span className="truncate font-mono text-xs font-medium">
                        {item.code}
                      </span>
                      <span className="text-xs text-muted-foreground">{item.meta}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className="text-[10px] font-normal text-muted-foreground"
                      >
                        {owner}
                      </Badge>
                      <Link2 className="size-3.5 text-muted-foreground" />
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </ScrollArea>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
