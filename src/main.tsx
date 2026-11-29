import { Toaster } from "@/components/ui/sonner";
import { RequireAuth } from "@/components/RequireAuth";
import { AppShell } from "@/components/AppShell";
import { LanguageProvider } from "@/lib/i18n";
import { runtimeErrorPresentation } from "@/lib/runtime-error";
import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import React, { StrictMode, useEffect, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes, useLocation, Navigate } from "react-router";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-500.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-600.css";
import "./index.css";

// ── ResizeObserver loop suppression ──────────────────────────────────────
// Recharts (Overview/Analyst charts) and Radix portals resize continuously,
// which makes the browser throw the benign "ResizeObserver loop completed
// with undelivered notifications" error — the preview surfaces it as a
// Build Error. Two guards, before anything mounts:
// 1. Debounce every ResizeObserver callback to the next animation frame so
//    the synchronous resize loop that produces the error cannot happen.
// 2. Swallow the exact error message from the window error event as a
//    fallback (e.g. observers created before this patch).
if (typeof window !== "undefined" && typeof window.ResizeObserver === "function") {
  const Original = window.ResizeObserver;
  const DebouncedResizeObserver = class extends Original {
    constructor(cb: ResizeObserverCallback) {
      let frame = 0;
      super((entries, observer) => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => cb(entries, observer));
      });
    }
  };
  (window as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver =
    DebouncedResizeObserver;
}
window.addEventListener("error", (e) => {
  if (
    e.message ===
      "ResizeObserver loop completed with undelivered notifications." ||
    e.message === "ResizeObserver loop limit exceeded"
  ) {
    e.stopImmediatePropagation();
  }
});

// Lazy load route components for better code splitting
const Landing = lazy(() => import("./pages/Landing.tsx"));
const AuthPage = lazy(() => import("./pages/Auth.tsx"));
const Overview = lazy(() => import("./pages/app/Overview.tsx"));
const Cabinets = lazy(() => import("./pages/app/Cabinets.tsx"));
const CabinetDetailPage = lazy(() => import("./pages/app/CabinetDetail.tsx"));
const Clients = lazy(() => import("./pages/app/Clients.tsx"));
const ClientDetailPage = lazy(() => import("./pages/app/ClientDetail.tsx"));
const Uploads = lazy(() => import("./pages/app/Uploads.tsx"));
const Users = lazy(() => import("./pages/app/Users.tsx"));
const Network = lazy(() => import("./pages/app/Network.tsx"));
const SwitchDetailPage = lazy(() => import("./pages/app/SwitchDetail.tsx"));
const TvCableDetailPage = lazy(() => import("./pages/app/TvCableDetail.tsx"));
const NetworkMapPage = lazy(() => import("./pages/app/NetworkMap.tsx"));
const NetworkDiagramPage = lazy(() => import("./pages/app/NetworkDiagram.tsx"));
const Readings = lazy(() => import("./pages/app/Readings.tsx"));
const ReadingsWorksheet = lazy(() => import("./pages/app/ReadingsWorksheet.tsx"));
const Bills = lazy(() => import("./pages/app/Bills.tsx"));
const Collections = lazy(() => import("./pages/app/Collections.tsx"));
const Expenses = lazy(() => import("./pages/app/Expenses.tsx"));
const Tasks = lazy(() => import("./pages/app/Tasks.tsx"));
const BillReceipts = lazy(() => import("./pages/app/BillReceipts.tsx"));
const SettingsPage = lazy(() => import("./pages/app/Settings.tsx"));
const HistoryPage = lazy(() => import("./pages/app/History.tsx"));
const AnalystPage = lazy(() => import("./pages/app/Analyst.tsx"));
const JobStatusPage = lazy(() => import("./pages/app/JobStatus.tsx"));
const TenantsPage = lazy(() => import("./pages/app/Tenants.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));
const Forbidden = lazy(() => import("./pages/Forbidden.tsx"));

// Simple loading fallback for route transitions
function RouteLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-pulse text-muted-foreground">Loading...</div>
    </div>
  );
}

/** Hard guard so runtime errors never leave the preview as a blank page. */
class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string; stack: string }
> {
  state = { hasError: false, message: "", stack: "" };
  static getDerivedStateFromError(error: Error) {
    const presentation = runtimeErrorPresentation(error, import.meta.env.DEV);
    return {
      hasError: true,
      ...presentation,
    };
  }
  componentDidCatch(err: Error) {
    console.error("[WebContainer preview] Root crash:", err);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
          <div className="max-w-lg text-center">
            <p className="text-sm font-semibold">Preview runtime error</p>
            <p className="mt-2 text-xs text-muted-foreground break-words">
              {this.state.message}
            </p>
            {this.state.stack && (
              <pre className="mt-3 text-left text-[10px] leading-4 text-muted-foreground/80 max-h-40 overflow-auto rounded border border-border/60 p-2">
                {this.state.stack}
              </pre>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL as string);

function RouteSyncer() {
  const location = useLocation();
  useEffect(() => {
    window.parent.postMessage(
      { type: "iframe-route-change", path: location.pathname },
      "*",
    );
  }, [location.pathname]);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (event.data?.type === "navigate") {
        if (event.data.direction === "back") window.history.back();
        if (event.data.direction === "forward") window.history.forward();
      }
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  return null;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route
        path="/auth"
        element={<AuthPage redirectAfterAuth="/app" />}
      />
      <Route
        path="/app"
        element={
          <RequireAuth>
            <AppShell>
              <Overview />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/cabinets"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator"]}>
            <AppShell>
              <Cabinets />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/clients"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator"]}>
            <AppShell>
              <Clients />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/clients/:id"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator"]}>
            <AppShell>
              <ClientDetailPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/cabinets/:id"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator"]}>
            <AppShell>
              <CabinetDetailPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/uploads"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator"]}>
            <AppShell>
              <Uploads />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/users"
        element={
          <RequireAuth roles={["tenant_admin", "platform_admin"]}>
            <AppShell>
              <Users />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/network"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator"]}>
            <AppShell>
              <Network />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/network/switches/:id"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator"]}>
            <AppShell><SwitchDetailPage /></AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/network/cables/:id"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator"]}>
            <AppShell><TvCableDetailPage /></AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/map"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator"]}>
            <AppShell>
              <NetworkMapPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/map/diagram"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator"]}>
            <AppShell><NetworkDiagramPage /></AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/readings"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator"]}>
            <AppShell>
              <Readings />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/readings/worksheet"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator"]}>
            <AppShell>
              <ReadingsWorksheet />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/bills"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator", "collector", "customer"]}>
            <AppShell>
              <Bills />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/bills/:id/receipt"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator", "collector", "customer"]}>
            <BillReceipts />
          </RequireAuth>
        }
      />
      <Route
        path="/app/collections"
        element={
          <RequireAuth roles={["tenant_admin", "collector"]}>
            <AppShell>
              <Collections />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/expenses"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator"]}>
            <AppShell>
              <Expenses />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/tasks"
        element={
          <RequireAuth roles={["tenant_admin", "office_operator", "field_operator", "collector"]}>
            <AppShell>
              <Tasks />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/analyst"
        element={
          <RequireAuth roles={["tenant_admin", "platform_admin"]}>
            <AppShell>
              <AnalystPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/settings"
        element={
          <RequireAuth roles={["tenant_admin", "platform_admin"]}>
            <AppShell>
              <SettingsPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/history"
        element={
          <RequireAuth roles={["tenant_admin", "platform_admin"]}>
            <AppShell>
              <HistoryPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/jobs"
        element={
          <RequireAuth roles={["tenant_admin", "platform_admin"]}>
            <AppShell>
              <JobStatusPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/app/tenants"
        element={
          <RequireAuth roles={["platform_admin"]}>
            <AppShell>
              <TenantsPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route path="/403" element={<Forbidden />} />
      <Route path="/dashboard" element={<Navigate to="/app" replace />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RootErrorBoundary>
      <ConvexAuthProvider client={convex}>
        <LanguageProvider>
          <BrowserRouter>
            <RouteSyncer />
            <Suspense fallback={<RouteLoading />}>
              <AppRoutes />
            </Suspense>
          </BrowserRouter>
          <Toaster />
        </LanguageProvider>
      </ConvexAuthProvider>
    </RootErrorBoundary>
  </StrictMode>,
);
