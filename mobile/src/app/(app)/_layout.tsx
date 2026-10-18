import { useState } from "react";
import { Text, StyleSheet, Pressable, Modal, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Redirect, Tabs, useSegments } from "expo-router";
import { useAuthActions } from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import { Ionicons } from "@expo/vector-icons";
import { api, type Role } from "@/lib/api";
import { typeScale } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { ALL_APP_ROUTES, homeRouteForRole, isRouteAllowed, mobileAllowed, roleLabel, tabsForRole } from "@/lib/roles";
import { Loading } from "@/components/ui";
import { signOutAndReset } from "@/lib/session";

const ICONS: Record<string, React.ComponentProps<typeof Ionicons>["name"]> = {
  home: "home",
  clipboard: "clipboard",
  camera: "camera",
  cash: "cash",
  check: "checkmark-done",
  receipt: "receipt",
  search: "search",
};

/**
 * Every route file inside (app)/ must appear in lib/roles ALL_APP_ROUTES:
 * either as a visible tab for the role, or explicitly hidden with href:null.
 * A route missing from a role's tab list is HIDDEN, never shown by accident.
 * (Data access is enforced server-side regardless; this is purely UI.)
 */

/**
 * Authenticated area. Guards session + role, then renders the role's tabs.
 */
export default function AppLayout() {
  const segments = useSegments();
  const { isLoading, isAuthenticated, user } = useCurrentUser();
  const { signOut } = useAuthActions();
  const [menuOpen, setMenuOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  // Realtime archive probe: flipping the tenant's archived flag on the web
  // immediately lands affected mobile users on the blocked screen.
  const tenantArchived = useQuery(api.tenants.myTenantArchived, isAuthenticated ? {} : "skip");

  if (isLoading) return <Loading label="Loading workspace…" />;
  if (!isAuthenticated) return <Redirect href="/(auth)/login" />;
  if (user?.mustChangePassword) return <Redirect href="/(auth)/change-password" />;
  // Platform admins are web-only: the mobile app is tenant-scoped field work.
  if (!mobileAllowed(user?.role)) return <MobileBlocked role={user?.role} />;
  // Archived workspace: the platform admin paused this tenant. Data access is
  // also blocked server-side (sign-in + every tenant-scoped query).
  if (tenantArchived) return <ArchivedBlocked />;

  const tabs = tabsForRole(user?.role);
  const visible = new Map(tabs.map((tab) => [tab.href.replace("/(app)/", ""), tab]));
  const currentScreen = segments[segments.length - 1];
  // A hidden tab is still addressable by a deep link. Keep the visible route
  // aligned with the role — FAIL-CLOSED: unknown or unlisted screens redirect
  // too, so a future route file can never render outside its role's tabs.
  // Convex handlers remain the authorization boundary either way.
  if (!isRouteAllowed(currentScreen, user?.role)) {
    return <Redirect href={homeRouteForRole(user?.role)} />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: t.primary,
          tabBarInactiveTintColor: t.textMuted,
          tabBarStyle: {
            position: "absolute",
            // Floating pill — bottom margin keeps the label text clear of the
            // Android gesture-nav bar (insets.bottom overlaps its top edge).
            bottom: Math.max(insets.bottom, 16) + 10,
            left: 14,
            right: 14,
            height: 64,
            paddingTop: 8,
            backgroundColor: t.tabBarBg,
            borderRadius: 22,
            borderTopWidth: 0,
            borderTopColor: "transparent",
            shadowColor: t.night,
            shadowOpacity: 0.35,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 6 },
            elevation: 10,
          },
          tabBarLabelStyle: { fontSize: 10.5, fontWeight: "700" },
          // Floating pill is absolutely positioned, so scenes get no automatic
          // bottom inset. Pad the scene container so list content always ends
          // ABOVE the pill instead of scrolling behind it (pill 64 tall +
          // bottom offset ~58 + breathing room).
          sceneStyle: { backgroundColor: t.bg, paddingBottom: 64 + Math.max(insets.bottom, 16) + 10 + 16 },
        }}
      >
        {ALL_APP_ROUTES.map((name) => {
          const tab = visible.get(name);
          if (!tab) {
            // Role must not see this screen — hide it from the tab bar.
            return <Tabs.Screen key={name} name={name} options={{ href: null }} />;
          }
          return (
            <Tabs.Screen
              key={name}
              name={name}
              options={{
                title: tab.label,
                tabBarIcon: ({ color }) => (
                  <Ionicons name={ICONS[tab.icon] ?? "ellipse"} size={22} color={color} />
                ),
              }}
            />
          );
        })}
      </Tabs>

      {/* Floating profile chip → account menu (below the status bar) */}
      <Pressable
        style={[s.chip, { top: 14 + insets.top }]}
        onPress={() => setMenuOpen(true)}
      >
        <LinearGradient
          colors={[t.auroraA, t.auroraB]}
          start={{ x: 0, y: 1 }}
          end={{ x: 1, y: 0 }}
          style={s.chipGrad}
        >
          <Text style={s.chipText}>{initials(user?.name || user?.phone)}</Text>
        </LinearGradient>
      </Pressable>

      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={[s.backdrop, { backgroundColor: t.modalBackdrop }]} onPress={() => setMenuOpen(false)}>
          <View style={[s.sheet, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Text style={[s.sheetName, { color: t.text }]}>{user?.name || "Unnamed"}</Text>
            <Text style={[s.sheetRole, { color: t.primary }]}>{roleLabel(user?.role)}</Text>
            <Text style={[s.sheetPhone, { color: t.textMuted }]}>{user?.phone ?? ""}</Text>
            <ThemePicker />
            <Pressable
              style={[s.signOut, { borderColor: t.danger }]}
              onPress={() => {
                setMenuOpen(false);
                void signOutAndReset(signOut);
              }}
            >
              <Text style={[s.signOutText, { color: t.danger }]}>Sign out</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

/**
 * Dark / light chooser inside the account menu. Segmented two-option row;
 * the choice persists per device (lib/useTheme.tsx).
 */
export function ThemePicker() {
  const { mode, setMode, t } = useTheme();
  const options: { key: "dark" | "light"; label: string; icon: "moon" | "sunny" }[] = [
    { key: "dark", label: "Dark", icon: "moon" },
    { key: "light", label: "Light", icon: "sunny" },
  ];
  return (
    <View style={[picker.wrap, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}>
      <Text style={[picker.title, { color: t.textMuted }]}>Theme</Text>
      <View style={picker.row}>
        {options.map((o) => {
          const on = mode === o.key;
          return (
            <Pressable
              key={o.key}
              onPress={() => setMode(o.key)}
              style={[
                picker.opt,
                on && { backgroundColor: t.primary, borderColor: t.primary },
                !on && { borderColor: t.border },
              ]}
            >
              <Ionicons name={o.icon} size={15} color={on ? t.onPrimary : t.textMuted} />
              <Text style={[picker.optText, { color: on ? t.onPrimary : t.textMuted }]}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const picker = StyleSheet.create({
  wrap: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  title: {
    fontSize: typeScale.xs,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  row: { flexDirection: "row", gap: 8 },
  opt: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9,
    borderWidth: 1,
  },
  optText: { fontSize: typeScale.sm, fontWeight: "700" },
});

/**
 * Shown when the user's tenant has been archived by the platform admin.
 * The server also blocks every query and new sign-ins — this screen just
 * explains why the app suddenly stopped working. Sign out is offered so a
 * shared device can switch accounts.
 */
function ArchivedBlocked() {
  const { signOut } = useAuthActions();
  const { t } = useTheme();
  return (
    <View style={[blocked.wrap, { backgroundColor: t.bg }]}>
      <View style={[blocked.badge, { backgroundColor: t.warningSoft }]}>
        <Ionicons name="archive-outline" size={30} color={t.warning} />
      </View>
      <Text style={[blocked.title, { color: t.text }]}>Workspace archived</Text>
      <Text style={[blocked.body, { color: t.textMuted }]}>
        This workspace has been archived by the platform administrator.
        Access is disabled — contact them if you believe this is a mistake.
      </Text>
      <Pressable
        style={[blocked.signOut, { borderColor: t.danger }]}
        onPress={() => void signOutAndReset(signOut)}
      >
        <Text style={[blocked.signOutText, { color: t.danger }]}>Sign out</Text>
      </Pressable>
    </View>
  );
}

/**
 * Shown to platform admins who sign in on mobile: their role is web-only.
 * Sign out is offered so a shared device can switch accounts.
 */
function MobileBlocked({ role }: { role: Role | undefined }) {
  const { signOut } = useAuthActions();
  const { t } = useTheme();
  return (
    <View style={[blocked.wrap, { backgroundColor: t.bg }]}>
      <LinearGradient
        colors={[t.auroraA, t.auroraB]}
        start={{ x: 0, y: 1 }}
        end={{ x: 1, y: 0 }}
        style={blocked.badge}
      >
        <Ionicons name="desktop-outline" size={30} color={t.night} />
      </LinearGradient>
      <Text style={[blocked.title, { color: t.text }]}>{role === "platform_admin" ? "Web only" : "No mobile access"}</Text>
      <Text style={[blocked.body, { color: t.textMuted }]}>
        {role === "platform_admin"
          ? "Platform administrators manage tenants from the web dashboard. Mobile is limited to tenant field work."
          : "This account needs an assigned mobile role. Contact an administrator."}
      </Text>
      <Pressable
        style={[blocked.signOut, { borderColor: t.danger }]}
        onPress={() => void signOutAndReset(signOut)}
      >
        <Text style={[blocked.signOutText, { color: t.danger }]}>Sign out</Text>
      </Pressable>
    </View>
  );
}

function initials(name: string | null | undefined): string {
  if (!name) return "•";
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => (p[0] ?? "").toUpperCase()).join("") || "•";
}

const s = StyleSheet.create({
  chip: {
    position: "absolute",
    top: 14, // nudged at runtime by the safe-area inset
    right: 16,
    width: 38,
    height: 38,
    borderRadius: 19,
    padding: 0,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  chipGrad: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: { color: "#060B1E", fontWeight: "800", fontSize: 13 },
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
  },
  sheet: {
    width: "100%",
    borderRadius: 20,
    padding: 22,
    gap: 6,
    borderWidth: 1,
  },
  sheetName: { fontSize: typeScale.xl, fontWeight: "800" },
  sheetRole: { fontSize: typeScale.sm, fontWeight: "700" },
  sheetPhone: { fontSize: typeScale.sm, marginBottom: 4 },
  signOut: {
    marginTop: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  signOutText: { fontWeight: "700", fontSize: typeScale.md },
});

const blocked = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 14,
  },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: typeScale.xl, fontWeight: "800" },
  body: {
    fontSize: typeScale.sm,
    textAlign: "center",
    lineHeight: 20,
    maxWidth: 300,
  },
  signOut: {
    marginTop: 10,
    paddingVertical: 12,
    paddingHorizontal: 36,
    borderRadius: 12,
    borderWidth: 1,
  },
  signOutText: { fontWeight: "700", fontSize: typeScale.md },
});
