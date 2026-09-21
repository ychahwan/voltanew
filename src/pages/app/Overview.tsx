import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import { usePeriod } from "@/hooks/use-period";
import { fmtMoney } from "@/lib/format";
import { ROLES } from "@/convex/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Cable,
  Boxes,
  HandCoins,
  ReceiptText,
  Users,
  Zap,
  Activity,
} from "lucide-react";
import { Link } from "react-router";
import { useState } from "react";

export default function Overview() {
  const { user } = useAuth();
  const role = user?.role;
  const { year, month, label } = usePeriod();
  const [seeding, setSeeding] = useState(false);
  const isCustomer = role === ROLES.CUSTOMER;

  const totals = useQuery(api.bills.totalsByPeriod, { year, month });
  const clients = useQuery(api.clients.list, {});
  const cabinets = useQuery(api.cabinets.list, {});
  const settings = useQuery(api.settings.get, {});
  const events = useQuery(api.events.recent, { limit: 12 });
  const seedDemo = useMutation(api.seed.demoData);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {isCustomer ? "My account" : "Overview"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isCustomer
              ? "Your bills, payments, and services at a glance."
              : `${label} · live utility metrics`}
          </p>
        </div>
        {settings && (
          <Badge variant="secondary" className="gap-1.5 rounded-full px-3 py-1">
            <span
              className={`size-2 rounded-full ${
                settings.stationStatus === "operational"
                  ? "bg-emerald-500"
                  : settings.stationStatus === "maintenance"
                    ? "bg-amber-500"
                    : "bg-red-500"
              }`}
            />
            Station {settings.stationStatus}
          </Badge>
        )}
      </div>

      {isCustomer && <CustomerOverview />}

      {!isCustomer && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              icon={ReceiptText}
              label={`Billed (${label})`}
              value={totals ? fmtMoney(totals.total) : "…"}
              sub={totals ? `${totals.count} bills` : undefined}
            />
            <MetricCard
              icon={HandCoins}
              label="Collected (paid)"
              value={totals ? fmtMoney(totals.paid) : "…"}
              sub={
                totals && totals.total > 0
                  ? `${Math.round((totals.paid / totals.total) * 100)}% of billed`
                  : undefined
              }
            />
            <MetricCard
              icon={Users}
              label="Active clients"
              value={
                clients
                  ? String(clients.filter((c) => c.status === "active").length)
                  : "…"
              }
            />
            <MetricCard
              icon={Boxes}
              label="Cabinets"
              value={cabinets ? String(cabinets.length) : "…"}
              sub={
                cabinets
                  ? `${cabinets.filter((c) => c.status !== "operational").length} need attention`
                  : undefined
              }
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="card-layered rounded-2xl lg:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Activity className="size-4 text-primary" />
                  Activity feed (realtime)
                </CardTitle>
              </CardHeader>
              <CardContent>
                {!events && (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                )}
                {events && events.length === 0 && (
                  <div className="rounded-xl border border-dashed border-border p-8 text-center">
                    <p className="text-sm text-muted-foreground">
                      No activity yet. Load demo data to explore the full flow:
                      cabinets → clients → cables & switches → bills →
                      collections.
                    </p>
                    <Button
                      size="sm"
                      className="mt-4"
                      disabled={seeding}
                      onClick={async () => {
                        setSeeding(true);
                        try {
                          await seedDemo({});
                        } catch (err) {
                          console.error(err);
                        } finally {
                          setSeeding(false);
                        }
                      }}
                    >
                      {seeding ? "Seeding…" : "Load demo data"}
                    </Button>
                  </div>
                )}
                <div className="space-y-3">
                  {(events ?? []).map((e) => (
                    <div key={e._id} className="flex items-start gap-3 text-sm">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                      <div className="min-w-0">
                        <p className="font-medium leading-tight">{e.type}</p>
                        {e.summary && (
                          <p className="truncate text-xs text-muted-foreground">
                            {e.summary}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card className="card-layered rounded-2xl">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Quick actions</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Button asChild variant="secondary" className="w-full justify-start">
                    <Link to="/app/clients">
                      <Users className="size-4" /> Manage clients
                    </Link>
                  </Button>
                  <Button asChild variant="secondary" className="w-full justify-start">
                    <Link to="/app/network">
                      <Cable className="size-4" /> Cables & switches
                    </Link>
                  </Button>
                  <Button asChild variant="secondary" className="w-full justify-start">
                    <Link to="/app/bills">
                      <ReceiptText className="size-4" /> Generate bills
                    </Link>
                  </Button>
                  <Button asChild variant="secondary" className="w-full justify-start">
                    <Link to="/app/collections">
                      <HandCoins className="size-4" /> Approve collections
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card className="card-layered rounded-2xl">
      <CardContent className="p-5">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <Icon className="size-4 text-muted-foreground" />
        </div>
        <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
        {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
      </CardContent>
    </Card>
  );
}

function CustomerOverview() {
  const clients = useQuery(api.clients.list, {});
  const client = clients?.[0];

  const myCables = useQuery(
    api.network.listTvCables,
    client ? { clientId: client._id } : "skip",
  );
  const mySwitches = useQuery(
    api.network.listSwitches,
    client ? { clientId: client._id } : "skip",
  );

  if (!clients) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!client) {
    return (
      <Card className="card-layered rounded-2xl">
        <CardContent className="p-8 text-center text-sm text-muted-foreground">
          Your account is not linked to a client record yet. Please contact your
          operator.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <MetricCard
        icon={ReceiptText}
        label="Balance due"
        value={fmtMoney(client.balanceDue, "USD")}
      />
      <MetricCard icon={Cable} label="TV cables" value={String(myCables?.length ?? 0)} />
      <MetricCard icon={Zap} label="Switches" value={String(mySwitches?.length ?? 0)} />
    </div>
  );
}
