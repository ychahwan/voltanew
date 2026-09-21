import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { usePeriod } from "@/hooks/use-period";
import { MONTH_NAMES } from "@/lib/format";
import { Gauge, Plus } from "lucide-react";

type Switch = {
  _id: string;
  code: string;
  clientId: string;
  billingMode: "fixed" | "consumption";
  status: string;
};
type Client = { _id: string; name: string; code: string };
type Reading = {
  _id: any;
  switchId: string;
  clientId: string;
  year: number;
  month: number;
  prevValue: number;
  currValue: number;
  kwh: number;
};

export default function Readings() {
  const period = usePeriod();
  const year = period.year;
  const month = period.month;
  const switches = useQuery(api.network.listSwitches, {}) as Switch[] | undefined;
  const clients = useQuery(api.clients.list, {}) as Client[] | undefined;
  const readings = useQuery(api.readings.listByPeriod, { year, month }) as Reading[] | undefined;
  const recordReading = useMutation(api.readings.record);
  const removeReading = useMutation(api.readings.remove);

  const [open, setOpen] = useState(false);
  const [selYear, setSelYear] = useState(year);
  const [selMonth, setSelMonth] = useState(month);
  const [form, setForm] = useState({ switchId: "", currValue: "" });

  const consumptionSwitches = (switches ?? []).filter(
    (s) => s.billingMode === "consumption" && s.status === "active",
  );

  const clientName = (id: string) => clients?.find((c) => c._id === id)?.name ?? id;
  const switchCode = (id: string) => switches?.find((s) => s._id === id)?.code ?? id;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Meter readings</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Record kWh per consumption switch. kWh = current − previous value.
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="size-4" /> Record reading
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>Record reading</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Year</Label>
                  <Input
                    type="number"
                    value={selYear}
                    onChange={(e) => setSelYear(Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Month</Label>
                  <Select
                    value={String(selMonth)}
                    onValueChange={(v) => setSelMonth(Number(v))}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {MONTH_NAMES.map((m, i) => (
                        <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Switch (consumption mode)</Label>
                <Select
                  value={form.switchId}
                  onValueChange={(v) => setForm({ ...form, switchId: v })}
                >
                  <SelectTrigger><SelectValue placeholder="Select switch" /></SelectTrigger>
                  <SelectContent>
                    {consumptionSwitches.map((s) => (
                      <SelectItem key={s._id} value={s._id}>
                        {s.code} — {clientName(s.clientId)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Current meter value</Label>
                <Input
                  type="number"
                  value={form.currValue}
                  onChange={(e) => setForm({ ...form, currValue: e.target.value })}
                  placeholder="10370"
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                disabled={!form.switchId || form.currValue === ""}
                onClick={async () => {
                  try {
                    await recordReading({
                      switchId: form.switchId as any,
                      year: selYear,
                      month: selMonth,
                      currValue: Number(form.currValue),
                    });
                    toast.success("Reading recorded");
                    setOpen(false);
                    setForm({ switchId: "", currValue: "" });
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Failed");
                  }
                }}
              >
                Save reading
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Period selector */}
      <div className="flex gap-2">
        <Select value={String(month)} onValueChange={(v) => period.setMonth(Number(v))}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            {MONTH_NAMES.map((m, i) => (
              <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="number"
          className="w-24"
          value={year}
          onChange={(e) => period.setYear(Number(e.target.value))}
        />
      </div>

      {!readings && <p className="text-sm text-muted-foreground">Loading…</p>}
      {readings && readings.length === 0 && (
        <Card className="card-layered rounded-2xl">
          <CardContent className="flex flex-col items-center p-10 text-center">
            <Gauge className="size-8 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">
              No readings for this period.
            </p>
          </CardContent>
        </Card>
      )}

      {readings && readings.length > 0 && (
        <Card className="card-layered overflow-hidden rounded-2xl">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Switch</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead className="text-right">Prev</TableHead>
                  <TableHead className="text-right">Current</TableHead>
                  <TableHead className="text-right">kWh</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {readings.map((r) => (
                  <TableRow key={r._id}>
                    <TableCell className="font-mono text-xs">
                      {switchCode(r.switchId)}
                    </TableCell>
                    <TableCell>{clientName(r.clientId)}</TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {r.prevValue.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right">
                      {r.currValue.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {r.kwh}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={async () => {
                          try {
                            await removeReading({ id: r._id });
                            toast.success("Reading removed");
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Failed");
                          }
                        }}
                      >
                        Remove
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
