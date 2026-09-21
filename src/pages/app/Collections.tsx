import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
import { fmtMoney, PAYMENT_STATUS_STYLE } from "@/lib/format";
import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import { Check, HandCoins, X } from "lucide-react";

type Payment = {
  _id: string;
  billId: string;
  clientId: string;
  amount: number;
  currency: string;
  method: "cash" | "transfer";
  note?: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
};

type Client = { _id: string; name: string; code: string };
type Bill = { _id: string; year: number; month: number; total: number };

export default function Collections() {
  const { user } = useAuth();
  const role = user?.role;
  const canReview =
    role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;

  const payments = useQuery(api.payments.list, {}) as Payment[] | undefined;
  const clients = useQuery(api.clients.list, {}) as Client[] | undefined;
  const approve = useMutation(api.payments.approve);
  const reject = useMutation(api.payments.reject);

  const [filter, setFilter] = useState("all");

  const clientName = (id: string) => clients?.find((c) => c._id === id)?.name ?? "—";

  const filtered = (payments ?? []).filter(
    (p) => filter === "all" || p.status === filter,
  );

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Collections</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {canReview
              ? "Review collected payments and approve them. Bills flip to paid automatically."
              : "Your submitted collections and their review status."}
          </p>
        </div>
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="sm:w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="approved">Approved</SelectItem>
            <SelectItem value="rejected">Rejected</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {!payments && <p className="text-sm text-muted-foreground">Loading…</p>}
      {payments && filtered.length === 0 && (
        <Card className="card-layered rounded-2xl">
          <CardContent className="flex flex-col items-center p-10 text-center">
            <HandCoins className="size-8 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">
              No collections yet. Collectors can record payments from the Bills page.
            </p>
          </CardContent>
        </Card>
      )}

      {filtered.length > 0 && (
        <Card className="card-layered overflow-hidden rounded-2xl">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Client</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Recorded</TableHead>
                  {canReview && <TableHead className="text-right">Review</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((p) => (
                  <TableRow key={p._id}>
                    <TableCell className="font-medium">
                      {clientName(p.clientId)}
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {fmtMoney(p.amount, p.currency)}
                    </TableCell>
                    <TableCell className="capitalize">{p.method}</TableCell>
                    <TableCell>
                      <Badge className={`border-0 ${PAYMENT_STATUS_STYLE[p.status]}`}>
                        {p.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {new Date(p.createdAt).toLocaleDateString()}
                    </TableCell>
                    {canReview && (
                      <TableCell className="text-right">
                        {p.status === "pending" ? (
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              onClick={async () => {
                                try {
                                  await approve({ id: p._id as any });
                                  toast.success("Collection approved");
                                } catch (e) {
                                  toast.error(e instanceof Error ? e.message : "Failed");
                                }
                              }}
                            >
                              <Check className="size-4" /> Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-destructive hover:text-destructive"
                              onClick={async () => {
                                try {
                                  await reject({ id: p._id as any, reason: "Rejected by admin" });
                                  toast.success("Collection rejected");
                                } catch (e) {
                                  toast.error(e instanceof Error ? e.message : "Failed");
                                }
                              }}
                            >
                              <X className="size-4" />
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    )}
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
