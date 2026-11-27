import { memo, useCallback, useEffect } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuthActions } from "@convex-dev/auth/react";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { usePaginatedQuery, useQuery } from "convex/react";
import { Redirect, Tabs, router, useSegments } from "expo-router";
import { api, ROLES, type Role } from "@/lib/api";
import { useTheme } from "@/lib/useTheme";
import { useCurrentUser } from "@/lib/useCurrentUser";
import {
  ALL_APP_ROUTES,
  centerTabForRole,
  customerHardwareBackAction,
  homeRouteForRole,
  isRouteAllowed,
  mobileAllowed,
  tabsForRole,
  tabNavigationForRole,
  type TabDef,
} from "@/lib/roles";
import { Loading } from "@/components/ui";
import { signOutAndReset } from "@/lib/session";
import { AccountMenuProvider } from "@/components/AccountMenu";
import { useUiTheme, type UiColors } from "@/ui/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

/** Filled icon when focused, outline otherwise. */
const ICONS: Record<TabDef["icon"], { active: IconName; idle: IconName }> = {
  home: { active: "home", idle: "home-outline" },
  clipboard: { active: "clipboard", idle: "clipboard-outline" },
  camera: { active: "camera", idle: "camera-outline" },
  server: { active: "server", idle: "server-outline" },
  cash: { active: "cash", idle: "cash-outline" },
  check: { active: "checkmark-done", idle: "checkmark-done-outline" },
  receipt: { active: "receipt", idle: "receipt-outline" },
  search: { active: "search", idle: "search-outline" },
};

/** Route file → icon key. */
const ROUTE_ICON: Record<string, TabDef["icon"]> = {
  home: "home",
  tasks: "clipboard",
  scan: "server",
  "meter-scan": "camera",
  collections: "cash",
  approvals: "check",
  bills: "receipt",
  search: "search",
};

/** Left-to-right presentation order. Which tabs exist still comes from the role. */
const VISUAL_ORDER = ["home", "tasks", "approvals", "scan", "collections", "search", "bills"];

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
  const currentScreen = segments[segments.length - 1];
  const { isLoading, isAuthenticated, user } = useCurrentUser();
  // Realtime archive probe: flipping the tenant's archived flag on the web
  // immediately lands affected mobile users on the blocked screen.
  const tenantArchived = useQuery(api.tenants.myTenantArchived, isAuthenticated ? {} : "skip");

  useEffect(() => {
    const action = customerHardwareBackAction(user?.role, currentScreen);
    if (!isAuthenticated || action === null) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        const backAction = customerHardwareBackAction(user?.role, currentScreen);
        if (backAction === "bills") router.replace("/(app)/bills");
        // Customers have one root tab. Consuming Back there prevents the
        // native tab navigator from popping into an invalid route state.
        return backAction !== null;
      },
    );
    return () => subscription.remove();
  }, [currentScreen, isAuthenticated, user?.role]);

  if (isLoading) return <Loading label="Loading workspace…" />;
  if (!isAuthenticated) return <Redirect href="/(auth)/login" />;
  if (user?.mustChangePassword) return <Redirect href="/(auth)/change-password" />;
  // Platform admins are web-only: the mobile app is tenant-scoped field work.
  if (!mobileAllowed(user?.role)) return <MobileBlocked role={user?.role} />;
  // Archived workspace: the platform admin paused this tenant. Data access is
  // also blocked server-side (sign-in + every tenant-scoped query).
  if (tenantArchived) return <ArchivedBlocked />;

  // A hidden tab is still addressable by a deep link. Keep the visible route
  // aligned with the role — FAIL-CLOSED: unknown or unlisted screens redirect
  // too, so a future route file can never render outside its role's tabs.
  // Convex handlers remain the authorization boundary either way.
  if (!isRouteAllowed(currentScreen, user?.role)) {
    return <Redirect href={homeRouteForRole(user?.role)} />;
  }

  return <WorkspaceTabs role={user?.role} />;
}

// Segment subscriptions update on every navigation. Keep that guard separate
// from the navigator so a route change does not recreate its configuration.
const WorkspaceTabs = memo(function WorkspaceTabs({ role }: { role: Role | undefined }) {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const visible = new Map(tabsForRole(role).map((tab) => [tab.href.replace("/(app)/", ""), tab]));

  // Every screen renders the account avatar in its own header (ui/ScreenHeader),
  // so the layout adds no floating chip — the top-right button is identical
  // on Home, Tasks, Meter scan, Collect, Approvals, Bills and Search.

  return (
    <AccountMenuProvider>
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <Tabs
          {...tabNavigationForRole(role)}
          tabBar={(props) => <RoleTabBar {...props} role={role} />}
          screenOptions={{
            headerShown: false,
            // The floating pill is absolutely positioned, so the scene gets a
            // matching bottom inset — content never ends behind the bar.
            sceneStyle: {
              backgroundColor: t.bg,
              paddingBottom: 68 + Math.max(insets.bottom, 16) + 12,
            },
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
                }}
              />
            );
          })}
        </Tabs>
      </View>
    </AccountMenuProvider>
  );
});

// ── Floating, role-aware tab bar ────────────────────────────────────────────

/** Derive the tab bar contract from Tabs itself — no extra dependency. */
type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>["tabBar"]>>[0];
type TabBarRoute = TabBarProps["state"]["routes"][number];

function orderOf(name: string): number {
  const index = VISUAL_ORDER.indexOf(name);
  return index === -1 ? VISUAL_ORDER.length : index;
}

const RoleTabBar = memo(function RoleTabBar({
  state,
  descriptors,
  navigation,
  role,
}: TabBarProps & { role: Role | undefined }) {
  const { color, styles } = useUiTheme(createTabStyles);
  const insets = useSafeAreaInsets();
  const isAdmin = role === ROLES.TENANT_ADMIN;

  // Badge source: the same pending page the Approvals screen reads.
  const pendingPage = usePaginatedQuery(
    api.payments.listWithBillPage,
    isAdmin ? { status: "pending" } : "skip",
    { initialNumItems: 9 },
  );
  const pendingCount = isAdmin ? pendingPage.results.length : 0;

  // Only the role's own tabs are rendered, even though hidden routes still
  // exist in `state.routes` (registered with `href: null`).
  const allowed = new Set(tabsForRole(role).map((tab) => tab.href.replace("/(app)/", "")));
  const routes = state.routes
    .filter((route) => allowed.has(route.name))
    .sort((a, b) => orderOf(a.name) - orderOf(b.name));
  const centerName = centerTabForRole(role);
  const centerRoute = centerName ? routes.find((route) => route.name === centerName) : undefined;

  const go = useCallback(
    (route: TabBarRoute, index: number) => {
      const event = navigation.emit({
        type: "tabPress",
        target: route.key,
        canPreventDefault: true,
      });
      if (event.defaultPrevented) return;
      void Haptics.selectionAsync().catch(() => {});
      if (state.index !== index) navigation.navigate(route.name);
    },
    [navigation, state.index],
  );

  const renderTab = (route: TabBarRoute) => {
    const index = state.routes.findIndex((entry) => entry.key === route.key);
    const focused = state.index === index;
    const options = descriptors[route.key]?.options;
    const label = options?.title ?? route.name;
    const icons = ICONS[ROUTE_ICON[route.name] ?? "home"];

    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={label}
        onPress={() => go(route, index)}
        style={styles.item}
      >
        <Ionicons
          name={focused ? icons.active : icons.idle}
          size={22}
          color={focused ? color.accent : color.tabInactive}
        />
        <Text
          numberOfLines={1}
          style={[styles.label, { color: focused ? color.accent : color.tabInactive }]}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const left = routes.filter((route) => route.key !== centerRoute?.key && orderOf(route.name) < orderOf(centerRoute?.name ?? ""));
  const right = routes.filter((route) => route.key !== centerRoute?.key && orderOf(route.name) > orderOf(centerRoute?.name ?? ""));

  return (
    <View
      style={[
        styles.bar,
        { bottom: 16 + insets.bottom, backgroundColor: color.card, borderColor: color.border },
      ]}
    >
      {left.map(renderTab)}
      {centerRoute ? (
        <CenterTab
          route={centerRoute}
          focused={state.routes[state.index]?.key === centerRoute.key}
          label={descriptors[centerRoute.key]?.options?.title ?? centerRoute.name}
          icon={ROUTE_ICON[centerRoute.name] ?? "check"}
          badge={centerRoute.name === "approvals" ? pendingCount : 0}
          onPress={() => go(centerRoute, state.routes.findIndex((entry) => entry.key === centerRoute.key))}
        />
      ) : null}
      {right.map(renderTab)}
    </View>
  );
});

const CenterTab = memo(function CenterTab({
  route,
  focused,
  label,
  icon,
  badge,
  onPress,
}: {
  route: TabBarRoute;
  focused: boolean;
  label: string;
  icon: TabDef["icon"];
  badge: number;
  onPress: () => void;
}) {
  const { color, styles } = useUiTheme(createTabStyles);
  const icons = ICONS[icon];
  return (
    <Pressable
      key={route.key}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={badge > 0 ? `${label}, ${badge} pending` : label}
      onPress={onPress}
      style={styles.centerWrap}
    >
      <View style={styles.centerButton}>
        <Ionicons name={icons.active} size={26} color={color.onAccent} />
        {badge > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge > 9 ? "9+" : badge}</Text>
          </View>
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        style={[styles.centerLabel, { color: focused ? color.accent : color.tabInactive }]}
      >
        {label}
      </Text>
    </Pressable>
  );
});

function createTabStyles(color: UiColors) {
  return StyleSheet.create({
  bar: {
    position: "absolute",
    left: 16,
    right: 16,
    height: 68,
    borderRadius: 24,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    shadowColor: "#000000",
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  item: {
    flex: 1,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingVertical: 6,
  },
  label: { fontSize: 11, fontWeight: "600" },
  centerWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-start",
    minHeight: 52,
  },
  centerButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    marginTop: -22,
    backgroundColor: color.accent,
    borderWidth: 4,
    borderColor: color.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  centerLabel: { fontSize: 11, fontWeight: "600", marginTop: 2 },
  badge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: color.rose,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 11, fontWeight: "800", color: color.onRose },
  });
}

// ── Blocked states ──────────────────────────────────────────────────────────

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

function MobileBlocked({ role }: { role: Role | undefined }) {
  const { signOut } = useAuthActions();
  const { t } = useTheme();
  return (
    <View style={[blocked.wrap, { backgroundColor: t.bg }]}>
      <View style={[blocked.badge, { backgroundColor: t.surfaceAlt }]}>
        <Ionicons name="desktop-outline" size={30} color={t.textMuted} />
      </View>
      <Text style={[blocked.title, { color: t.text }]}>
        {role === "platform_admin" ? "Web only" : "No mobile access"}
      </Text>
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

const blocked = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 14 },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 22, fontWeight: "800" },
  body: { fontSize: 14, textAlign: "center", lineHeight: 20, maxWidth: 300 },
  signOut: {
    marginTop: 10,
    paddingVertical: 12,
    paddingHorizontal: 36,
    borderRadius: 12,
    borderWidth: 1,
  },
  signOutText: { fontWeight: "700", fontSize: 16 },
});
