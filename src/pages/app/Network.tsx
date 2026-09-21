import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtMoney, parseMoneyToCents } from "@/lib/format";
import { Cable, Plus, Zap, Trash2 } from "lucide-react";

type Client = { _id: any; name: string; code: string };
type Cabinet = {
  _id: string;
  kind: "tv" | "electricity";
  name: string;
  code: string;
};
type TvCable = {
  _id: any;
  code: string;
  clientId: string;
  cabinetId: string;
  price?: number;
  status: string;
};
type Switch = {
  _id: any;
  code: string;
  cableCode: string;
  clientId: string;
  cabinetId: string;
  type: string;
  billingMode: "fixed" | "consumption";
  price?: number;
  status: string;
};

const SWITCH_TYPES = ["5A", "10A", "15A", "20A", "TRIPHASE"] as const;

export default function Network() {
  const clients = useQuery(api.clients.list, {}) as Client[] | undefined;
  const cabinets = useQuery(api.cabinets.list, {}) as Cabinet[] | undefined;
  const cables = useQuery(api.network.listTvCables, {}) as TvCable[] | undefined;
  const switches = useQuery(api.network.listSwitches, {}) as Switch[] | undefined;
  const settings = useQuery(api.settings.get, {});

  const createCable = useMutation(api.network.createTvCable);
  const removeCable = useMutation(api.network.removeTvCable);
  const createSwitch = useMutation(api.network.createSwitch);
  const removeSwitch = useMutation(api.network.removeSwitch);

  const [cableOpen, setCableOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [cableForm, setCableForm] = useState({
    clientId: "",
    cabinetId: "",
    code: "",
    price: "",
  });
  const [switchForm, setSwitchForm] = useState({
    clientId: "",
    cabinetId: "",
    code: "",
    cableCode: "",
    type: "10A",
    billingMode: "fixed" as "fixed" | "consumption",
    price: "",
  });

  const clientName = (id: string) =>
    clients?.find((c) => c._id === id)?.name ?? id;
  const cabinetName = (id: string) =>
    cabinets?.find((c) => c._id === id)?.code ?? id;

  const tvCabinets = (cabinets ?? []).filter((c) => c.kind === "tv");
  const elecCabinets = (cabinets ?? []).filter((c) => c.kind === "electricity");

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">TV Cables & Switches</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Assign TV cables and electricity switches to clients. Prices fall back
          to tenant defaults.
        </p>
      </div>

      <Tabs defaultValue="cables">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="cables" className="gap-1.5">
              <Cable className="size-4" /> TV cables
            </TabsTrigger>
            <TabsTrigger value="switches" className="gap-1.5">
              <Zap className="size-4" /> Switches
            </TabsTrigger>
          </TabsList>

          {/* New cable dialog */}
          <Dialog open={cableOpen} onOpenChange={setCableOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="size-4" /> New TV cable
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader><DialogTitle>New TV cable</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label>Client</Label>
                  <Select
                    value={cableForm.clientId}
                    onValueChange={(v) => setCableForm({ ...cableForm, clientId: v })}
                  >
                    <SelectTrigger><SelectValue placeholder="Select client" /></SelectTrigger>
                    <SelectContent>
                      {(clients ?? []).map((c) => (
                        <SelectItem key={c._id} value={c._id}>
                          {c.name} ({c.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>TV cabinet</Label>
                  <Select
                    value={cableForm.cabinetId}
                    onValueChange={(v) => setCableForm({ ...cableForm, cabinetId: v })}
                  >
                    <SelectTrigger><SelectValue placeholder="Select cabinet" /></SelectTrigger>
                    <SelectContent>
                      {tvCabinets.map((c) => (
                        <SelectItem key={c._id} value={c._id}>
                          {c.name} ({c.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Cable code</Label>
                    <Input
                      value={cableForm.code}
                      onChange={(e) => setCableForm({ ...cableForm, code: e.target.value })}
                      placeholder="TVC-010"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Price (blank = default {settings ? fmtMoney(settings.defaultCablePrice, settings.currency) : "…"})</Label>
                    <Input
                      value={cableForm.price}
                      onChange={(e) => setCableForm({ ...cableForm, price: e.target.value })}
                      placeholder="5.00"
                    />
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button
                  disabled={!cableForm.clientId || !cableForm.cabinetId || !cableForm.code}
                  onClick={async () => {
                    try {
                      await createCable({
                        clientId: cableForm.clientId as any,
                        cabinetId: cableForm.cabinetId as any,
                        code: cableForm.code,
                        price: cableForm.price
                          ? parseMoneyToCents(cableForm.price)
                          : undefined,
                      });
                      toast.success("TV cable created");
                      setCableOpen(false);
                      setCableForm({ clientId: "", cabinetId: "", code: "", price: "" });
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Failed");
                    }
                  }}
                >
                  Create cable
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* New switch dialog */}
          <Dialog open={switchOpen} onOpenChange={setSwitchOpen}>
            <DialogTrigger asChild>
              <Button size="sm" variant="outline">
                <Plus className="size-4" /> New switch
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader><DialogTitle>New electricity switch</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Client</Label>
                    <Select
                      value={switchForm.clientId}
                      onValueChange={(v) => setSwitchForm({ ...switchForm, clientId: v })}
                    >
                      <SelectTrigger><SelectValue placeholder="Select client" /></SelectTrigger>
                      <SelectContent>
                        {(clients ?? []).map((c) => (
                          <SelectItem key={c._id} value={c._id}>
                            {c.name} ({c.code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Electricity cabinet</Label>
                    <Select
                      value={switchForm.cabinetId}
                      onValueChange={(v) => setSwitchForm({ ...switchForm, cabinetId: v })}
                    >
                      <SelectTrigger><SelectValue placeholder="Select cabinet" /></SelectTrigger>
                      <SelectContent>
                        {elecCabinets.map((c) => (
                          <SelectItem key={c._id} value={c._id}>
                            {c.name} ({c.code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Switch code</Label>
                    <Input
                      value={switchForm.code}
                      onChange={(e) => setSwitchForm({ ...switchForm, code: e.target.value })}
                      placeholder="SW-010"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Cable code</Label>
                    <Input
                      value={switchForm.cableCode}
                      onChange={(e) => setSwitchForm({ ...switchForm, cableCode: e.target.value })}
                      placeholder="ELC-A1"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Type</Label>
                    <Select
                      value={switchForm.type}
                      onValueChange={(v) => setSwitchForm({ ...switchForm, type: v })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {SWITCH_TYPES.map((t) => (
                          <SelectItem key={t} value={t}>{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Billing</Label>
                    <Select
                      value={switchForm.billingMode}
                      onValueChange={(v) =>
                        setSwitchForm({ ...switchForm, billingMode: v as "fixed" | "consumption" })
                      }
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="fixed">Fixed sum</SelectItem>
                        <SelectItem value="consumption">By consumption</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {switchForm.billingMode === "fixed" && (
                  <div className="space-y-1.5">
                    <Label>Fixed price (blank = type default)</Label>
                    <Input
                      value={switchForm.price}
                      onChange={(e) => setSwitchForm({ ...switchForm, price: e.target.value })}
                      placeholder="3.00"
                    />
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button
                  disabled={
                    !switchForm.clientId || !switchForm.cabinetId || !switchForm.code || !switchForm.cableCode
                  }
                  onClick={async () => {
                    try {
                      await createSwitch({
                        clientId: switchForm.clientId as any,
                        cabinetId: switchForm.cabinetId as any,
                        code: switchForm.code,
                        cableCode: switchForm.cableCode,
                        type: switchForm.type as any,
                        billingMode: switchForm.billingMode,
                        price: switchForm.price
                          ? parseMoneyToCents(switchForm.price)
                          : undefined,
                      });
                      toast.success("Switch created");
                      setSwitchOpen(false);
                      setSwitchForm({
                        clientId: "", cabinetId: "", code: "", cableCode: "",
                        type: "10A", billingMode: "fixed", price: "",
                      });
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Failed");
                    }
                  }}
                >
                  Create switch
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <TabsContent value="cables" className="mt-4">
          {!cables && <p className="text-sm text-muted-foreground">Loading…</p>}
          {cables && cables.length === 0 && (
            <Card className="card-layered rounded-2xl">
              <CardContent className="p-10 text-center text-sm text-muted-foreground">
                No TV cables yet.
              </CardContent>
            </Card>
          )}
          {cables && cables.length > 0 && (
            <Card className="card-layered overflow-hidden rounded-2xl">
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code</TableHead>
                      <TableHead>Client</TableHead>
                      <TableHead className="hidden md:table-cell">Cabinet</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {cables.map((c) => (
                      <TableRow key={c._id}>
                        <TableCell className="font-mono text-xs">{c.code}</TableCell>
                        <TableCell>{clientName(c.clientId)}</TableCell>
                        <TableCell className="hidden font-mono text-xs text-muted-foreground md:table-cell">
                          {cabinetName(c.cabinetId)}
                        </TableCell>
                        <TableCell className="text-right">
                          {c.price !== undefined
                            ? fmtMoney(c.price, settings?.currency ?? "USD")
                            : "default"}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            onClick={async () => {
                              try {
                                await removeCable({ id: c._id });
                                toast.success("Cable removed");
                              } catch (e) {
                                toast.error(e instanceof Error ? e.message : "Failed");
                              }
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="switches" className="mt-4">
          {!switches && <p className="text-sm text-muted-foreground">Loading…</p>}
          {switches && switches.length === 0 && (
            <Card className="card-layered rounded-2xl">
              <CardContent className="p-10 text-center text-sm text-muted-foreground">
                No switches yet.
              </CardContent>
            </Card>
          )}
          {switches && switches.length > 0 && (
            <Card className="card-layered overflow-hidden rounded-2xl">
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Billing</TableHead>
                      <TableHead className="hidden md:table-cell">Client</TableHead>
                      <TableHead className="hidden lg:table-cell">Cabinet</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {switches.map((s) => (
                      <TableRow key={s._id}>
                        <TableCell className="font-mono text-xs">
                          {s.code}
                          <span className="block text-[10px] text-muted-foreground">
                            cable {s.cableCode}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{s.type}</Badge>
                        </TableCell>
                        <TableCell className="text-sm">
                          {s.billingMode === "fixed" ? "Fixed" : "Consumption"}
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          {clientName(s.clientId)}
                        </TableCell>
                        <TableCell className="hidden font-mono text-xs text-muted-foreground lg:table-cell">
                          {cabinetName(s.cabinetId)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            onClick={async () => {
                              try {
                                await removeSwitch({ id: s._id });
                                toast.success("Switch removed");
                              } catch (e) {
                                toast.error(e instanceof Error ? e.message : "Failed");
                              }
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
