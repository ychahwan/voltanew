import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import {
  ArrowRight,
  Cable,
  Gauge,
  HandCoins,
  ReceiptText,
  ShieldCheck,
  Tv,
  Zap,
  Boxes,
  Users,
} from "lucide-react";
import { Link } from "react-router";
import { useLanguage } from "@/lib/i18n";

const FEATURES = [
  {
    icon: Tv,
    title: "Cable TV distribution",
    body: "Cabinets, clients, and every TV cable in one registry — with per-cable pricing that can override the house rate.",
  },
  {
    icon: Zap,
    title: "Electricity management",
    body: "Switches by type (5A → triphase), fixed or consumption billing, and monthly kWh readings per switch.",
  },
  {
    icon: ReceiptText,
    title: "Billing & collections",
    body: "One click generates every bill for the month. Collectors record payments; admins approve and reconcile.",
  },
  {
    icon: ShieldCheck,
    title: "Six roles, one platform",
    body: "Platform admin, tenant admin, office operator, field operator, collector, and customer portals — scoped automatically.",
  },
  {
    icon: Gauge,
    title: "Realtime by default",
    body: "Bills, approvals, and station status update live across every open dashboard — no refresh needed.",
  },
  {
    icon: HandCoins,
    title: "USD & LBP",
    body: "Bill in either currency with tenant-level fees and a settings page your finance team will actually enjoy.",
  },
];

const ROLE_CARDS = [
  { icon: Users, label: "Office operator", desc: "Add & manage client accounts" },
  { icon: Gauge, label: "Field operator", desc: "Record monthly kWh readings" },
  { icon: HandCoins, label: "Collector", desc: "Collect payments in the field" },
  { icon: ShieldCheck, label: "Admins", desc: "Approve collections & set fees" },
];

export default function Landing() {
  const { isLoading, isAuthenticated, user } = useAuth();
  const { t } = useLanguage();
  const role = user?.role;
  const dashboardLabel =
    role && role !== ROLES.CUSTOMER ? t("Open workspace") : t("Go to portal");

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Nav */}
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary font-bold text-primary-foreground">
              G
            </div>
            <span className="text-lg font-semibold tracking-tight">Volta</span>
          </div>
          <nav className="hidden items-center gap-8 text-sm font-medium text-muted-foreground md:flex">
            <a href="#features" className="transition-colors hover:text-foreground">{t("Features")}</a>
            <a href="#roles" className="transition-colors hover:text-foreground">{t("Roles")}</a>
            <a href="#how" className="transition-colors hover:text-foreground">{t("How it works")}</a>
          </nav>
          <div className="flex items-center gap-2">
            {!isLoading && isAuthenticated ? (
              <Button asChild className="rounded-full">
                <Link to="/app">
                  {dashboardLabel}
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" className="rounded-full">
                  <Link to="/auth">{t("Sign in")}</Link>
                </Button>
                <Button asChild className="rounded-full">
                  <Link to="/auth">
                    {t("Get started")}
                    <ArrowRight className="size-4" />
                  </Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="hero-glow grid-backdrop relative overflow-hidden">
        <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <div className="max-w-3xl">
            <Badge variant="secondary" className="mb-5 rounded-full px-3 py-1 text-xs font-medium">
              {t("Cable TV + Electricity, unified")}
            </Badge>
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
              {t("Run your entire utility —")}
              <span className="text-primary"> {t("from cabinet to bill.")}</span>
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
              {t("Volta manages cable TV distribution and electricity networks: cabinets, clients, cables, switches, meter readings, bills, and collections — with realtime updates and full multi-tenant roles.")}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild size="lg" className="rounded-full">
                <Link to="/auth">
                  {t("Start managing")}
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="rounded-full">
                <Link to="/auth">{t("Sign in")}</Link>
              </Button>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">
              {t("Phone/password sign-in · No credit card · Free to start")}
            </p>
          </div>
        </div>
      </section>

      {/* Stats strip */}
      <section className="border-y border-border/60 bg-card/60">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-6 px-4 py-8 sm:px-6 lg:grid-cols-4">
          {[
            ["100k+", "users supported"],
            ["USD + LBP", "dual currency"],
            ["6 roles", "fine-grained access"],
            ["Realtime", "bill & payment sync"],
          ].map(([big, small]) => (
            <div key={small} className="text-center lg:text-left">
              <p className="text-2xl font-semibold tracking-tight">{big}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t(small)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-semibold tracking-tight">
            {t("Everything a distribution utility needs")}
          </h2>
          <p className="mt-3 text-muted-foreground">
            {t("Version 1 focuses on what matters: the network, the customers, and the money.")}
          </p>
        </div>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <Card
              key={f.title}
              className="card-layered rounded-2xl border-border/70 transition-transform duration-200 hover:-translate-y-0.5"
            >
              <CardContent className="p-6">
                <div className="mb-4 flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <f.icon className="size-5" />
                </div>
                <h3 className="font-semibold tracking-tight">{t(f.title)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {t(f.body)}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* Roles */}
      <section id="roles" className="border-y border-border/60 bg-muted/40">
        <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-3xl font-semibold tracking-tight">
              {t("Built for the whole team")}
            </h2>
            <p className="mt-3 text-muted-foreground">
              {t("Each role gets exactly the tools they need — nothing more, nothing less.")}
            </p>
          </div>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {ROLE_CARDS.map((r) => (
              <Card key={r.label} className="card-layered rounded-2xl border-border/70">
                <CardContent className="p-6">
                  <r.icon className="size-6 text-primary" />
                  <p className="mt-4 font-semibold">{t(r.label)}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t(r.desc)}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">
              {t("From meter to money in four steps")}
            </h2>
            <ol className="mt-8 space-y-6">
              {[
                ["Register the network", "Add cabinets with code, location and GPS; attach clients."],
                ["Connect services", "Assign TV cables and electricity switches per client."],
                ["Read & generate", "Field operators record kWh; one click bills everyone."],
                ["Collect & approve", "Collectors gather payments; admins approve them live."],
              ].map(([title, body], i) => (
                <li key={title} className="flex gap-4">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-semibold">{t(title)}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{t(body)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <Card className="card-layered rounded-2xl border-border/70 p-8">
            <div className="space-y-4">
              {[
                ["TV-A · Main street", "3 cables · operational", Boxes],
                ["SW-002 · 15A switch", "120 kWh this month", Zap],
                ["Bill · September", "$12.00 · awaiting payment", ReceiptText],
                ["Collection · approved", "$12.00 · by M. Karam", HandCoins],
              ].map(([title, sub, Icon]) => {
                const I = Icon as typeof Boxes;
                return (
                  <div
                    key={title as string}
                    className="flex items-center gap-4 rounded-xl border border-border/60 bg-background p-4"
                  >
                    <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <I className="size-4" />
                    </div>
                    <div>
                      <p className="text-sm font-medium">{title as string}</p>
                      <p className="text-xs text-muted-foreground">{sub as string}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </section>

      {/* CTA */}
      <section className="border-t border-border/60 bg-primary">
        <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-primary-foreground">
                {t("Ready to electrify your operations?")}
              </h2>
              <p className="mt-2 text-primary-foreground/80">
                {t("Set up your utility in minutes — clients, cables, switches, bills.")}
              </p>
            </div>
            <Button asChild size="lg" variant="secondary" className="rounded-full">
              <Link to="/auth">
                {t("Create your workspace")}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <footer className="border-t border-border/60 bg-background">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-3 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <p>© {new Date().getFullYear()} Volta — {t("Utility management")}</p>
          <p>{t("Cable TV · Electricity · Billing")}</p>
        </div>
      </footer>
    </div>
  );
}
