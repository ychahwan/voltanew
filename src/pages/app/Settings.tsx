import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { parseMoneyToCents, fmtMoney } from "@/lib/format";
import { Save } from "lucide-react";

type Settings = {
  currency: "USD" | "LBP";
  defaultCablePrice: number;
  kwhRate?: number;
  fixedKwhFee?: number;
  stationStatus: "operational" | "maintenance" | "offline";
  switchTypePrices?: Record<string, number>;
};

const SWITCH_TYPES = ["5A", "10A", "15A", "20A", "TRIPHASE"] as const;

export default function SettingsPage() {
  const settings = useQuery(api.settings.get, {}) as Settings | undefined;
  const update = useMutation(api.settings.update);

  const [currency, setCurrency] = useState<"USD" | "LBP">("USD");
  const [cablePrice, setCablePrice] = useState("5.00");
  const [kwhRate, setKwhRate] = useState("0.10");
  const [fixedKwhFee, setFixedKwhFee] = useState("3.00");
  const [stationStatus, setStationStatus] = useState<"operational" | "maintenance" | "offline">("operational");
  const [switchPrices, setSwitchPrices] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (settings && !loaded) {
      setCurrency(settings.currency);
      setCablePrice((settings.defaultCablePrice / 100).toFixed(2));
      setKwhRate(((settings.kwhRate ?? 0) / 100).toFixed(2));
      setFixedKwhFee(((settings.fixedKwhFee ?? 0) / 100).toFixed(2));
      setStationStatus(settings.stationStatus);
      setSwitchPrices(
        Object.fromEntries(
          Object.entries(settings.switchTypePrices ?? {}).map(([k, v]) => [k, (v / 100).toFixed(2)]),
        ),
      );
      setLoaded(true);
    }
  }, [settings, loaded]);

  const save = async () => {
    setSaving(true);
    try {
      const typePrices: Record<string, number> = {};
      for (const [type, val] of Object.entries(switchPrices)) {
        if (val.trim() !== "") typePrices[type] = parseMoneyToCents(val);
      }
      await update({
        currency,
        defaultCablePrice: parseMoneyToCents(cablePrice),
        kwhRate: parseMoneyToCents(kwhRate),
        fixedKwhFee: parseMoneyToCents(fixedKwhFee),
        stationStatus,
        switchTypePrices: typePrices,
      });
      toast.success("Settings saved — applies to the next billing run");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Fees, currency and station status for your utility.
        </p>
      </div>

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">Billing</CardTitle>
          <CardDescription>Currency and default cable TV fee.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Currency</Label>
              <Select value={currency} onValueChange={(v) => setCurrency(v as "USD" | "LBP")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="USD">USD ($)</SelectItem>
                  <SelectItem value="LBP">LBP (ل.ل)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Default TV cable fee</Label>
              <Input value={cablePrice} onChange={(e) => setCablePrice(e.target.value)} />
              <p className="text-xs text-muted-foreground">
                Per cable per month; override per cable on the Network page.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">Electricity</CardTitle>
          <CardDescription>
            Consumption rate and fixed monthly fee used when no reading exists.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Price per kWh</Label>
              <Input value={kwhRate} onChange={(e) => setKwhRate(e.target.value)} />
              <p className="text-xs text-muted-foreground">Can vary each month — update before billing.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Fixed kWh fee (fallback)</Label>
              <Input value={fixedKwhFee} onChange={(e) => setFixedKwhFee(e.target.value)} />
              <p className="text-xs text-muted-foreground">Applied to fixed-mode switches without readings.</p>
            </div>
          </div>

          <div>
            <Label className="mb-2 block">Switch type prices (fixed mode)</Label>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {SWITCH_TYPES.map((t) => (
                <div key={t} className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">{t}</p>
                  <Input
                    value={switchPrices[t] ?? ""}
                    onChange={(e) =>
                      setSwitchPrices({ ...switchPrices, [t]: e.target.value })
                    }
                    placeholder="0.00"
                  />
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">Station status</CardTitle>
          <CardDescription>Shown to customers in realtime.</CardDescription>
        </CardHeader>
        <CardContent>
          <Select
            value={stationStatus}
            onValueChange={(v) => setStationStatus(v as typeof stationStatus)}
          >
            <SelectTrigger className="sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="operational">Operational</SelectItem>
              <SelectItem value="maintenance">Maintenance</SelectItem>
              <SelectItem value="offline">Offline</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button onClick={save} disabled={saving}>
          <Save className="size-4" />
          {saving ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </div>
  );
}
