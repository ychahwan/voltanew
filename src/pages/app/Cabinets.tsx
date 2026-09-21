import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fmtMoney, CABINET_STATUS_STYLE } from "@/lib/format";
import { Boxes, MapPin, Plus } from "lucide-react";

type Cabinet = {
  _id: any;
  kind: "tv" | "electricity";
  name: string;
  code: string;
  location: string;
  gpsLat?: number;
  gpsLng?: number;
  status: "operational" | "maintenance" | "offline";
};

export default function Cabinets() {
  const cabinets = useQuery(api.cabinets.list, {}) as Cabinet[] | undefined;
  const settings = useQuery(api.settings.get, {});
  const createCabinet = useMutation(api.cabinets.create);
  const updateCabinet = useMutation(api.cabinets.update);
  const removeCabinet = useMutation(api.cabinets.remove);

  const [kind, setKind] = useState<"all" | "tv" | "electricity">("all");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    kind: "tv" as "tv" | "electricity",
    name: "",
    code: "",
    location: "",
    gpsLat: "",
    gpsLng: "",
  });

  const filtered = (cabinets ?? []).filter(
    (c) => kind === "all" || c.kind === kind,
  );

  const submit = async () => {
    try {
      await createCabinet({
        kind: form.kind,
        name: form.name,
        code: form.code,
        location: form.location,
        gpsLat: form.gpsLat ? Number(form.gpsLat) : undefined,
        gpsLng: form.gpsLng ? Number(form.gpsLng) : undefined,
      });
      toast.success("Cabinet created");
      setOpen(false);
      setForm({ kind: "tv", name: "", code: "", location: "", gpsLat: "", gpsLng: "" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to create cabinet");
    }
  };

  const cycleStatus = async (c: Cabinet) => {
    const next =
      c.status === "operational"
        ? "maintenance"
        : c.status === "maintenance"
          ? "offline"
          : "operational";
    try {
      await updateCabinet({ id: c._id, status: next });
      toast.success(`Status → ${next}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Cabinets</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            TV and electricity distribution cabinets with code, location and GPS.
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="size-4" /> New cabinet
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>New cabinet</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Kind</Label>
                  <Select
                    value={form.kind}
                    onValueChange={(v) => setForm({ ...form, kind: v as "tv" | "electricity" })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="tv">TV</SelectItem>
                      <SelectItem value="electricity">Electricity</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Code</Label>
                  <Input
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    placeholder="TV-A"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Name</Label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="TV Cabinet A"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Location</Label>
                <Input
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Main street, bldg 12"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>GPS latitude</Label>
                  <Input
                    value={form.gpsLat}
                    onChange={(e) => setForm({ ...form, gpsLat: e.target.value })}
                    placeholder="33.8938"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>GPS longitude</Label>
                  <Input
                    value={form.gpsLng}
                    onChange={(e) => setForm({ ...form, gpsLng: e.target.value })}
                    placeholder="35.5018"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={submit} disabled={!form.name || !form.code || !form.location}>
                Create cabinet
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex gap-2">
        {(["all", "tv", "electricity"] as const).map((k) => (
          <Button
            key={k}
            size="sm"
            variant={kind === k ? "default" : "outline"}
            onClick={() => setKind(k)}
            className="rounded-full"
          >
            {k === "all" ? "All" : k === "tv" ? "TV" : "Electricity"}
          </Button>
        ))}
      </div>

      {!cabinets && <p className="text-sm text-muted-foreground">Loading…</p>}
      {cabinets && filtered.length === 0 && (
        <Card className="card-layered rounded-2xl">
          <CardContent className="flex flex-col items-center p-10 text-center">
            <Boxes className="size-8 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">
              No cabinets yet. Create your first TV or electricity cabinet.
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((c) => (
          <Card key={c._id} className="card-layered rounded-2xl">
            <CardContent className="p-5">
              <div className="flex items-start justify-between">
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Boxes className="size-5" />
                </div>
                <button
                  onClick={() => cycleStatus(c)}
                  title="Click to change status"
                  className="cursor-pointer"
                >
                  <Badge className={`border-0 ${CABINET_STATUS_STYLE[c.status]}`}>
                    {c.status}
                  </Badge>
                </button>
              </div>
              <p className="mt-3 font-semibold">{c.name}</p>
              <p className="text-xs font-mono text-muted-foreground">{c.code}</p>
              <p className="mt-2 flex items-center gap-1 text-sm text-muted-foreground">
                <MapPin className="size-3.5" />
                {c.location}
              </p>
              {(c.gpsLat !== undefined || c.gpsLng !== undefined) && (
                <p className="mt-1 text-xs text-muted-foreground">
                  GPS {c.gpsLat?.toFixed(4)}, {c.gpsLng?.toFixed(4)}
                </p>
              )}
              <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3">
                <span className="text-xs uppercase tracking-wide text-muted-foreground">
                  {c.kind === "tv" ? "TV cabinet" : "Electricity cabinet"}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={async () => {
                    try {
                      await removeCabinet({ id: c._id as any });
                      toast.success("Cabinet removed");
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Delete failed");
                    }
                  }}
                >
                  Remove
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
