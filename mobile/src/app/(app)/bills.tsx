import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { usePaginatedQuery, useQuery } from "convex/react";
import { Ionicons } from "@expo/vector-icons";
import { statusTone, type ChipTone } from "@/components/chipTones";
import { Card, Chip, Empty, Loading, Row, ScreenHeader } from "@/components/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { typeScale } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { formatBillBalance, formatBillMoney, monthLabel, timeAgo } from "@/lib/money";
import { customerBillStatus, customerOutstanding } from "@/lib/billStatus";

/**
 * Customer view — read-only bills for the client account linked to this user
 * (all server-scoped). Switches between current month and history.
 */
export default function MyBills() {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const [view, setView] = useState<"current" | "history">("current");

  const profile = useQuery(api.clients.myProfile, {});
  const settings = useQuery(api.settings.get, {});
  const displayCurrency = settings?.currency ?? "LBP";
  const clientId = profile?.client._id;
  const bills = useQuery(
    api.bills.listForClientWithState,
    clientId ? { clientId } : "skip",
  );
  const readingPage = usePaginatedQuery(
    api.clients.readingsPage,
    clientId ? { clientId } : "skip",
    { initialNumItems: 25 },
  );
  const [photo, setPhoto] = useState<{ url: string; label: string } | null>(null);

  // Approved meter photos per billing month, so each bill card can show the
  // photo of the customer's switch for that period.
  const photosByPeriod = useMemo(() => {
    const map = new Map<string, { url: string; switchCode: string }[]>();
    for (const r of readingPage.results ?? []) {
      if (!r.imageUrl) continue;
      const key = `${r.year}-${r.month}`;
      const list = map.get(key) ?? [];
      list.push({ url: r.imageUrl, switchCode: r.switchCode });
      map.set(key, list);
    }
    return map;
  }, [readingPage.results]);

  const billList = useMemo(() => bills?.available ? bills.bills : [], [bills]);

  // "This month" re-evaluates the calendar each time the bills data
  // refetches, so a long-open session picks up a month rollover too.
  const current = useMemo(() => {
    const d = new Date();
    return billList.filter(
      (b) => b.year === d.getFullYear() && b.month === d.getMonth() + 1,
    );
  }, [billList]);
  // History reads newest first — the server returns oldest-first (for the
  // staff "previous unpaid" logic), so invert it here for the client.
  const history = useMemo(
    () =>
      [...billList].sort(
        (a, b) => b.year - a.year || b.month - a.month || b.createdAt - a.createdAt,
      ),
    [billList],
  );
  const rows = view === "current" ? current : history;

  // Client-facing balance: bills whose total is reserved (paid, or pending
  // approval covering the full total) read as settled — see lib/billStatus.
  const balanceDue = useMemo(
    () => bills?.available ? formatBillBalance(customerOutstanding(billList)) : null,
    [billList, bills?.available],
  );

  if (profile === undefined || (clientId && bills === undefined)) {
    return <Loading label="Loading your bills…" />;
  }

  return (
    <>
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={rows}
      keyExtractor={(b) => b._id}
      contentContainerStyle={{ padding: 16, paddingTop: 16 + insets.top, gap: 10, paddingBottom: 120 }}
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 6 }}>
          <ScreenHeader title="My bills" />
          {profile ? (
            "unavailable" in profile ? (
              <Card>
                <Text style={{ color: t.textMuted }}>Service status is unavailable for this account. Your bills remain available below.</Text>
              </Card>
            ) : (
              <ClientProfileCard profile={profile} />
            )
          ) : null}
          <Card style={{ backgroundColor: t.primarySoft, borderColor: t.primary }}>
            <Text style={[s.balanceLabel, { color: t.textMuted }]}>Outstanding balance</Text>
            <Text style={[s.balance, { color: t.primary }]}>{clientId ? balanceDue ?? "Unavailable" : "—"}</Text>
            {bills?.available === false ? (
              <Text style={[s.muted, { color: t.textMuted }]}>This bill history exceeds the safe summary limit. No balance is shown.</Text>
            ) : null}
          </Card>
          <View style={s.tabs}>
            <TabBtn label="This month" active={view === "current"} onPress={() => setView("current")} />
            <TabBtn label="History" active={view === "history"} onPress={() => setView("history")} />
          </View>
        </View>
      }
      ListEmptyComponent={
        clientId && bills?.available === false ? (
          <Empty icon="alert-circle-outline" text="Bill history exceeds the safe display limit. Contact your utility office for an account statement." />
        ) : clientId ? (
          <Empty
            icon="receipt-outline"
            text={view === "current" ? "No bill for this month yet." : "No bills on file."}
          />
        ) : (
          <Empty icon="person-outline" text="No client account is linked to this login." />
        )
      }
      ListFooterComponent={
        clientId ? (
          <View style={{ gap: 10, marginTop: 18 }}>
            <Text style={[s.readingsTitle, { color: t.text }]}>Meter readings</Text>
            <Text style={[s.muted, { color: t.textMuted }]}>Monthly readings for your switches. Approved AI readings include their source photo.</Text>
            <UsageChart readings={readingPage.results ?? []} />
            {(readingPage.results ?? []).length === 0 ? (
              <Empty icon="speedometer-outline" text="No meter readings on file." />
            ) : (readingPage.results ?? []).map((reading) => (
              <Card key={reading._id}>
                <View style={s.cardTop}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[s.billTitle, { color: t.text }]}>{monthLabel(reading.year, reading.month)} · {reading.switchCode}</Text>
                    <Text style={[s.muted, { color: t.textMuted }]}>{reading.via === "ai" ? "AI verified reading" : "Manual reading"}</Text>
                  </View>
                  <Ionicons name="speedometer-outline" size={20} color={t.primary} />
                </View>
                <View style={{ marginTop: 6 }}>
                  <Row label="Previous reading" value={String(reading.prevValue)} />
                  <Row label="Current reading" value={String(reading.currValue)} />
                  <Row label="Usage" value={`${reading.kwh} kWh`} />
                </View>
                {reading.imageUrl ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`View meter photo for ${reading.switchCode}, ${monthLabel(reading.year, reading.month)}`}
                    onPress={() => setPhoto({ url: reading.imageUrl!, label: `${reading.switchCode} · ${monthLabel(reading.year, reading.month)}` })}
                    style={[s.photoButton, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}
                  >
                    <Image source={{ uri: reading.imageUrl }} style={s.photoThumb} contentFit="cover" />
                    <View style={{ flex: 1 }}>
                      <Text style={[s.photoTitle, { color: t.text }]}>View meter photo</Text>
                      <Text style={[s.muted, { color: t.textMuted }]}>Approved source image</Text>
                    </View>
                    <Ionicons name="open-outline" size={18} color={t.primary} />
                  </Pressable>
                ) : null}
              </Card>
            ))}
            {readingPage.status === "CanLoadMore" || readingPage.status === "LoadingMore" ? (
              <Pressable
                accessibilityRole="button"
                disabled={readingPage.status === "LoadingMore"}
                onPress={() => readingPage.loadMore(25)}
                style={[s.loadMore, { borderColor: t.border }]}
              >
                <Text style={[s.loadMoreText, { color: t.primary }]}>{readingPage.status === "LoadingMore" ? "Loading…" : "Load older readings"}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null
      }
      renderItem={({ item: b }) => {
        // Client-facing status: DB 'open' bills whose full total is reserved
        // (approved or pending-approval) read as 'paid' — the approval
        // workflow is internal, never shown to the client.
        const displayedStatus = customerBillStatus(b);
        return (
        <Card>
          <View style={s.cardTop}>
            <View style={{ flexShrink: 1, gap: 2 }}>
              <Text style={[s.billTitle, { color: t.text }]}>
                {b.number ? `Bill #${b.number}` : "Bill"} · {monthLabel(b.year, b.month)}
              </Text>
              <Text style={[s.muted, { color: t.textMuted }]}>updated {timeAgo(b.createdAt)}</Text>
            </View>
            <Chip
              label={displayedStatus}
              tone={statusTone(displayedStatus)}
            />
          </View>
          <View style={{ marginTop: 6 }}>
            <Row label="Total" value={formatBillMoney(b.total, b.currency, b.usdToLbpRate, displayCurrency, b.totalUsd)} />
            {b.paidAmount > 0 ? (
              <Row label="Paid" value={formatBillMoney(b.paidAmount, b.currency, b.usdToLbpRate, displayCurrency)} tone="success" />
            ) : null}
            {displayedStatus === "paid" ? null : (b.dueAmount ?? 0) > 0 ? (
              <Row label="Due" value={formatBillMoney(b.dueAmount, b.currency, b.usdToLbpRate, displayCurrency)} tone="warning" />
            ) : null}
          </View>
          {(photosByPeriod.get(`${b.year}-${b.month}`) ?? []).map((p) => (
            <Pressable
              key={`${p.switchCode}-${p.url}`}
              accessibilityRole="button"
              accessibilityLabel={`View switch photo for ${p.switchCode}, ${monthLabel(b.year, b.month)}`}
              onPress={() => setPhoto({ url: p.url, label: `${p.switchCode} · ${monthLabel(b.year, b.month)}` })}
              style={[s.photoButton, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}
            >
              <Image source={{ uri: p.url }} style={s.photoThumb} contentFit="cover" />
              <View style={{ flex: 1 }}>
                <Text style={[s.photoTitle, { color: t.text }]}>Switch {p.switchCode}</Text>
                <Text style={[s.muted, { color: t.textMuted }]}>Tap to view meter photo</Text>
              </View>
              <Ionicons name="open-outline" size={18} color={t.primary} />
            </Pressable>
          ))}
        </Card>
        );
      }}
    />
    <Modal visible={photo !== null} animationType="fade" onRequestClose={() => setPhoto(null)}>
      <View style={s.photoModal}>
        <View style={[s.photoModalHeader, { paddingTop: insets.top + 12 }]}>
          <Text style={s.photoModalTitle} numberOfLines={1}>{photo?.label ?? "Meter photo"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close meter photo" hitSlop={12} onPress={() => setPhoto(null)} style={s.closePhoto}>
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </Pressable>
        </View>
        {photo ? <Image source={{ uri: photo.url }} style={s.photoFull} contentFit="contain" /> : null}
      </View>
    </Modal>
    </>
  );
}

function TabBtn({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const { t } = useTheme();
  return (
    <Text
      onPress={onPress}
      style={[
        s.tabBtn,
        { color: t.textMuted, borderColor: t.border },
        active && { color: t.onPrimary, backgroundColor: t.primary, borderColor: t.primary },
      ]}
    >
      {label}
    </Text>
  );
}

type NetworkStatus = "up" | "down" | "maintenance";

interface ClientProfile {
  client: {
    _id: string;
    code: string;
    name: string;
    family?: string;
    address: string;
    status: string;
  };
  services: { cable: boolean; electricity: boolean };
  serviceStatus: { cable: NetworkStatus; electricity: NetworkStatus };
  networkStatus: NetworkStatus;
}

const STATUS_META: Record<NetworkStatus, { label: string; icon: "checkmark" | "close" | "build"; tone: ChipTone }> = {
  up: { label: "Up", icon: "checkmark", tone: "success" },
  down: { label: "Down", icon: "close", tone: "danger" },
  maintenance: { label: "Maintenance", icon: "build", tone: "warning" },
};

/**
 * Who the logged-in customer is, which services (TV cable, electricity) are
 * on their account, and the realtime connection status. The status cascade
 * (tenant outage → cabinet → per-service) is derived server-side in
 * clients.myProfile; this card only renders it.
 */
function ClientProfileCard({ profile }: { profile: ClientProfile }) {
  const { t } = useTheme();
  const overall = STATUS_META[profile.networkStatus];
  const services: { key: "cable" | "electricity"; label: string; icon: "tv-outline" | "flash-outline"; has: boolean; status: NetworkStatus }[] = [
    { key: "cable", label: "TV Cable", icon: "tv-outline", has: profile.services.cable, status: profile.serviceStatus.cable },
    { key: "electricity", label: "Electricity", icon: "flash-outline", has: profile.services.electricity, status: profile.serviceStatus.electricity },
  ];
  return (
    <Card>
      <View style={[s.profileRow, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}>
        <View style={{ flex: 1 }}>
          <Text style={[s.profileName, { color: t.text }]} numberOfLines={1}>
            {profile.client.name} {profile.client.family ?? ""}
          </Text>
          <Text style={[s.muted, { color: t.textMuted }]} numberOfLines={1}>
            {profile.client.code} · {profile.client.address}
          </Text>
        </View>
        <Chip label={overall.label} tone={overall.tone} icon={overall.icon} />
      </View>
      <View style={s.serviceRow}>
        {services.map((svc) => (
          <View
            key={svc.key}
            style={[
              s.servicePill,
              {
                borderColor: t.border,
                backgroundColor: t.surfaceAlt,
              },
            ]}
          >
            <Ionicons name={svc.icon} size={16} color={svc.has ? t.primary : t.textMuted} />
            <Text style={[s.serviceLabel, { color: svc.has ? t.text : t.textMuted }]} numberOfLines={1}>
              {svc.label}
            </Text>
            {svc.has ? (
              <View
                style={[
                  s.serviceDot,
                  {
                    backgroundColor:
                      svc.status === "up"
                        ? t.success
                        : svc.status === "maintenance"
                          ? t.warning
                          : t.danger,
                  },
                ]}
              />
            ) : (
              <Text style={[s.serviceNone, { color: t.textMuted }]}>—</Text>
            )}
          </View>
        ))}
      </View>
    </Card>
  );
}

/** Monthly kWh bars (summed across switches), oldest → newest, last 12 months. */
function UsageChart({ readings }: { readings: { year: number; month: number; kwh: number }[] }) {
  const { t } = useTheme();
  const points = useMemo(() => {
    const map = new Map<string, { year: number; month: number; kwh: number }>();
    for (const r of readings) {
      const key = `${r.year}-${r.month}`;
      const cur = map.get(key);
      if (cur) cur.kwh += Number(r.kwh) || 0;
      else map.set(key, { year: r.year, month: r.month, kwh: Number(r.kwh) || 0 });
    }
    return [...map.values()]
      .sort((a, b) => a.year - b.year || a.month - b.month)
      .slice(-12);
  }, [readings]);
  if (points.length < 2) return null;
  const max = Math.max(...points.map((p) => p.kwh), 1);
  return (
    <Card>
      <Text style={[s.billTitle, { color: t.text }]}>Usage (kWh per month)</Text>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6, height: 120, marginTop: 10 }}>
        {points.map((p) => (
          <View key={`${p.year}-${p.month}`} style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
            <Text style={{ fontSize: 10, color: t.textMuted }} numberOfLines={1}>{Math.round(p.kwh)}</Text>
            <View style={{ width: "100%", height: Math.max(4, (p.kwh / max) * 90), backgroundColor: t.primary, borderRadius: 4 }} />
            <Text style={{ fontSize: 10, color: t.textMuted }}>{p.month}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

const s = StyleSheet.create({
  profileRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingBottom: 10 },
  profileName: { fontSize: typeScale.md, fontWeight: "800" },
  serviceRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  servicePill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  serviceLabel: { fontSize: typeScale.xs, fontWeight: "700", flex: 1 },
  serviceDot: { width: 8, height: 8, borderRadius: 4 },
  serviceNone: { fontSize: typeScale.xs, fontWeight: "700" },
  balanceLabel: { fontSize: typeScale.sm, fontWeight: "600" },
  balance: { fontSize: 30, fontWeight: "800", marginTop: 2 },
  tabs: { flexDirection: "row", gap: 8 },
  tabBtn: {
    fontSize: typeScale.sm,
    fontWeight: "700",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    overflow: "hidden",
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  billTitle: { fontSize: typeScale.lg, fontWeight: "700" },
  muted: { fontSize: typeScale.xs },
  readingsTitle: { fontSize: typeScale.lg, fontWeight: "800" },
  photoButton: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 12, padding: 8, marginTop: 10 },
  photoThumb: { width: 72, height: 58, borderRadius: 8, backgroundColor: "#D8DEE8" },
  photoTitle: { fontSize: typeScale.sm, fontWeight: "700" },
  loadMore: { minHeight: 44, borderWidth: 1, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  loadMoreText: { fontSize: typeScale.sm, fontWeight: "700" },
  photoModal: { flex: 1, backgroundColor: "#080B12" },
  photoModalHeader: { paddingHorizontal: 16, paddingBottom: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  photoModalTitle: { flex: 1, color: "#FFFFFF", fontSize: typeScale.md, fontWeight: "700" },
  closePhoto: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  photoFull: { flex: 1, width: "100%" },
});
