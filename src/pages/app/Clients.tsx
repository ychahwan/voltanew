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
import { fmtMoney } from "@/lib/format";
import { Plus, Search, UserRound, UserPlus } from "lucide-react";

type Client = {
  _id: any;
  name: string;
  family?: string;
  address: string;
  building?: string;
  street?: string;
  code: string;
  status: "active" | "suspended" | "archived";
  balanceDue: number;
};

export default function Clients() {
  const clients = useQuery(api.clients.list, {}) as Client[] | undefined;
  const createClient = useMutation(api.clients.create);
  const updateClient = useMutation(api.clients.update);
  const linkUser = useMutation(api.clients.linkUser);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState(false);
  const [linkTarget, setLinkTarget] = useState<Client | null>(null);
  const [linkEmail, setLinkEmail] = useState("");
  const [form, setForm] = useState({
    name: "",
    family: "",
    address: "",
    building: "",
    street: "",
  });

  const filtered = (clients ?? []).filter((c) => {
    const s = search.toLowerCase();
    const matchSearch =
      !s ||
      c.name.toLowerCase().includes(s) ||
      c.code.toLowerCase().includes(s) ||
      c.address.toLowerCase().includes(s);
    const matchStatus = status === "all" || c.status === status;
    return matchSearch && matchStatus;
  });

  const submit = async () => {
    try {
      await createClient({
        name: form.name,
        family: form.family || undefined,
        address: form.address,
        building: form.building || undefined,
        street: form.street || undefined,
      });
      toast.success("Client created");
      setOpen(false);
      setForm({ name: "", family: "", address: "", building: "", street: "" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to create client");
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Clients</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage customer accounts — name, family, address, building, street.
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="size-4" /> New client
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>New client</DialogTitle>
              <DialogDescription>
                The account code is generated automatically.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>First name</Label>
                  <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label>Family</Label>
                  <Input value={form.family} onChange={(e) => setForm({ ...form, family: e.target.value })} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Address</Label>
                <Input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Bldg 12, 3rd floor"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Building</Label>
                  <Input value={form.building} onChange={(e) => setForm({ ...form, building: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label>Street</Label>
                  <Input value={form.street} onChange={(e) => setForm({ ...form, street: e.target.value })} />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={submit} disabled={!form.name || !form.address}>
                Create client
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Link-user dialog */}
      <Dialog
        open={!!linkTarget}
        onOpenChange={(o) => {
          if (!o) {
            setLinkTarget(null);
            setLinkEmail("");
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Link portal user</DialogTitle>
            <DialogDescription>
              The user must already be signed up. They will get the Customer role
              and see their own bills.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Email of signed-up user</Label>
            <Input
              value={linkEmail}
              onChange={(e) => setLinkEmail(e.target.value)}
              placeholder="customer@example.com"
            />
          </div>
          <DialogFooter>
            <Button
              disabled={!linkEmail.includes("@")}
              onClick={async () => {
                if (!linkTarget) return;
                try {
                  await linkUser({ id: linkTarget._id, email: linkEmail });
                  toast.success("Customer linked");
                  setLinkTarget(null);
                  setLinkEmail("");
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Link failed");
                }
              }}
            >
              Link user
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, code or address…"
            className="pl-9"
          />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="sm:w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="suspended">Suspended</SelectItem>
            <SelectItem value="archived">Archived</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {!clients && <p className="text-sm text-muted-foreground">Loading…</p>}
      {clients && filtered.length === 0 && (
        <Card className="card-layered rounded-2xl">
          <CardContent className="flex flex-col items-center p-10 text-center">
            <UserRound className="size-8 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">No clients found.</p>
          </CardContent>
        </Card>
      )}

      {filtered.length > 0 && (
        <Card className="card-layered rounded-2xl overflow-hidden">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden md:table-cell">Address</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Balance due</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((c) => (
                  <TableRow key={c._id}>
                    <TableCell className="font-mono text-xs">{c.code}</TableCell>
                    <TableCell className="font-medium">
                      {c.name}
                      {c.family && (
                        <span className="text-muted-foreground"> {c.family}</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {[c.building, c.street, c.address].filter(Boolean).join(" · ")}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="secondary"
                        className={
                          c.status === "active"
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                            : ""
                        }
                      >
                        {c.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {fmtMoney(c.balanceDue)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setLinkTarget(c)}
                          title="Link portal user"
                        >
                          <UserPlus className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            const next =
                              c.status === "active" ? "suspended" : "active";
                            try {
                              await updateClient({ id: c._id, status: next });
                              toast.success(`Client ${next}`);
                            } catch (e) {
                              toast.error(e instanceof Error ? e.message : "Update failed");
                            }
                          }}
                        >
                          {c.status === "active" ? "Suspend" : "Activate"}
                        </Button>
                      </div>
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
