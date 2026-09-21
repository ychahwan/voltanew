import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { useAuth } from "@/hooks/use-auth";
import {
  fmtMoney,
  parseMoneyToCents,
  periodLabel,
  BILL_STATUS_STYLE,
} from "@/lib/format";
import { ROLES } from "@/convex/schema";
import { ReceiptText, Sparkles, Eye } from "lucide-react";

type Bill = {
  _id: string;
  clientId: string;
  year: number;
  month: number;
  currency: string;
  lines: { key: string; label: string; unitPrice: number; quantity: number; amount: number }[];
  total: number;
  kwh?: number;
  status: "draft" | "open" | "paid" | "void";
};

type Client = { _id: string; name: string; code: string };

export default function Bills() {
  const { user } = useAuth();
  const role = user?.role;
  const isCustomer = role === ROLES.CUSTOMER;
  const { year, month, setMonth, setYear } = usePeriod();

  const bills = useQuery(api.bills.list, { year, month }) as Bill[] | undefined;
  const clients = useQuery(api.clients.list, {}) as Client[] | undefined;
  const settings = useQuery(api.settings.get, {});
  const generate = useMutation(api.bills.generateForPeriod);
  void generate;

  const collect = useMutation(api.payments.record);
  const voidBill = useMutation(api.bills.voidBill);

  const [generating, setGenerating] = useState(false);
  const [detail, setDetail] = useState<Bill | null>(null);
  const [collectFor, setCollectFor] = useState<Bill | null>(null);
  const [collectAmount, setCollectAmount] = useState("");
  const [collectMethod, setCollectMethod] = useState<"cash" | "transfer">("cash");

  const clientName = (id: string) => clients?.find((c) => c._id === id)?.name ?? "—";
  const canGenerate =
    role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;
  const canCollect =
    role === ROLES.COLLECTOR || role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;
  const canVoid = canGenerate;

  const doGenerate = async () => {
    setGenerating(true);
    try {
      const res = await generate({ year, month });
      toast.success(
        `Generated ${res.created} bill(s)${res.skipped ? `, skipped ${res.skipped} existing` : ""}`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Generation failed");
    } finally {
      setGenerating(false);
    }
  };

  const doCollect = async () => {
    if (!collectFor) return;
    try {
      await collect({
        billId: collectFor._id as any,
        amount: parseMoneyToCents(collectAmount),
        method: collectMethod,
      });
      toast.success("Collection recorded — pending admin approval");
      setCollectFor(null);
      setCollectAmount("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Bills</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {periodLabel(year, month)} · updates live as payments are approved.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={String(month)} onValueChange={(v) => setMonth(Number(v))}>
            <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>
              {MONTH_NAMES_SHORT.map((m, i) => (
                <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="number"
            className="w-24"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          />
          {canGenerate && (
            <Button onClick={doGenerate} disabled={generating}>
              <Sparkles className="size-4" />
              {generating ? "Generating…" : "Generate bills"}
            </Button>
          )}
        </div>
      </div>

      {!bills && <p className="text-sm text-muted-foreground">Loading…</p>}
      {bills && bills.length === 0 && (
        <Card className="card-layered rounded-2xl">
          <CardContent className="flex flex-col items-center p-10 text-center">
            <ReceiptText className="size-8 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">
              No bills for {periodLabel(year, month)}.
              {canGenerate && " Generate them from active clients' cables & switches."}
            </p>
          </CardContent>
        </Card>
      )}

      {bills && bills.length > 0 && (
        <Card className="card-layered overflow-hidden rounded-2xl">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Client</TableHead>
                  <TableHead className="text-right">Lines</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bills.map((b) => (
                  <TableRow key={b._id}>
                    <TableCell className="font-medium">
                      {clientName(b.clientId)}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {b.lines.length}
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {fmtMoney(b.total, b.currency)}
                    </TableCell>
                    <TableCell>
                      <Badge className={`border-0 ${BILL_STATUS_STYLE[b.status]}`}>
                        {b.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDetail(b)}
                        >
                          <Eye className="size-4" />
                        </Button>
                        {canCollect && (b.status === "open" || b.status === "draft") && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setCollectFor(b);
                              setCollectAmount((b.total / 100).toFixed(2));
                            }}
                          >
                            Collect
                          </Button>
                        )}
                        {canVoid && b.status !== "void" && b.status !== "paid" && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            onClick={async () => {
                              try {
                                await voidBill({ id: b._id as any });
                                toast.success("Bill voided");
                              } catch (e) {
                                toast.error(e instanceof Error ? e.message : "Failed");
                              }
                            }}
                          >
                            Void
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Bill detail dialog */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Bill detail</DialogTitle>
            <DialogDescription>
              {detail && `${periodLabel(detail.year, detail.month)} · ${clientName(detail.clientId)}`}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-3">
              <div className="rounded-xl border border-border/60">
                {detail.lines.map((l) => (
                  <div
                    key={l.key}
                    className="flex items-center justify-between border-b border-border/40 px-4 py-2 text-sm last:border-0"
                  >
                    <span>{l.label}</span>
                    <span className="font-medium">
                      {fmtMoney(l.amount, detail.currency)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between bg-muted/50 px-4 py-2.5 text-sm font-semibold">
                  <span>Total</span>
                  <span>{fmtMoney(detail.total, detail.currency)}</span>
                </div>
              </div>
              {detail.kwh !== undefined && (
                <p className="text-xs text-muted-foreground">
                  Based on {detail.kwh} kWh consumption.
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Collect dialog */}
      <Dialog open={!!collectFor} onOpenChange={(o) => !o && setCollectFor(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Record collection</DialogTitle>
            <DialogDescription>
              Goes to admin for approval before the bill is marked paid.
            </DialogDescription>
          </DialogHeader>
          {collectFor && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {clientName(collectFor.clientId)} ·{" "}
                {fmtMoney(collectFor.total, collectFor.currency)}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Amount</Label>
                  <Input
                    value={collectAmount}
                    onChange={(e) => setCollectAmount(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Method</Label>
                  <Select
                    value={collectMethod}
                    onValueChange={(v) => setCollectMethod(v as "cash" | "transfer")}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cash">Cash</SelectItem>
                      <SelectItem value="transfer">Transfer</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button onClick={doCollect}>Record collection</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const MONTH_NAMES_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
