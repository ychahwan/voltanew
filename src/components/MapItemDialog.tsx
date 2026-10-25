import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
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

type MappingCandidate = FunctionReturnType<typeof api.network.clientMappingCandidates>[number];

interface MapItemDialogProps {
  /** "cable" | "switch" | null (null = closed) */
  kind: "cable" | "switch" | null;
  /** Target client to map the item to */
  clientId: Id<"clients">;
  clientName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after a successful mapping */
  onDone?: () => void;
}

/**
 * Map an existing (currently linked to another client) cable or switch to the
 * selected client. Searchable list with current-owner info and warnings.
 */
export function MapItemDialog({
  kind,
  clientId,
  clientName,
  open,
  onOpenChange,
  onDone,
}: MapItemDialogProps) {
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const updateCable = useMutation(api.network.updateTvCable);
  const updateSwitch = useMutation(api.network.updateSwitch);
  const items = useQuery(
    api.network.clientMappingCandidates,
    open && kind !== null
      ? { kind, clientId, search: search.trim() || undefined }
      : "skip",
  );

  const map = async (item: MappingCandidate) => {
    setBusyId(item.id);
    try {
      if (item.kind === "cable") {
        await updateCable({ id: item.id, clientId });
      } else {
        await updateSwitch({ id: item.id, clientId });
      }
      toast.success(`${item.code} mapped to ${clientName}`);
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
            placeholder={`Search ${kind} code by prefix…`}
            className="pl-8"
            autoFocus
          />
        </div>

        <ScrollArea className="h-64 rounded-md border">
          <div className="p-1">
            {items === undefined ? (
              <p className="p-4 text-center text-sm text-muted-foreground">Searching…</p>
            ) : items.length === 0 ? (
              <p className="p-4 text-center text-sm text-muted-foreground">
                No {kind}s found
                {search ? ` matching the code prefix “${search}”` : ". Try searching by code to find more assets."}
              </p>
            ) : (
              items.map((item) => {
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => map(item)}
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
                      <span className="text-xs text-muted-foreground">{item.meta} · {item.currentCabinetCode}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className="text-[10px] font-normal text-muted-foreground"
                      >
                        {item.clientName || "another client"}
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
