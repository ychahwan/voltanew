import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, type Id } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { monthLabel } from "@/lib/money";
import { parseManualReadingValue } from "@/features/manual-reading/reading-value";
import { Button } from "@/ui/Button";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { useUiTheme, space, surface, type, type UiColors } from "@/ui/theme";

const PAGE_SIZE = 25;

/** Record a meter value from the phone without using the camera or OCR. */
export default function ManualReadingRoute() {
  const { color, styles } = useUiTheme(createStyles);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ cabinetId?: string }>();
  const cabinetId = typeof params.cabinetId === "string"
    ? params.cabinetId as Id<"cabinets">
    : undefined;
  const [selectedSwitchId, setSelectedSwitchId] = useState<Id<"switches"> | null>(null);
  const [currentValue, setCurrentValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const now = useMemo(() => new Date(), []);
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  const cabinet = useQuery(api.cabinets.get, cabinetId ? { id: cabinetId } : "skip");
  const switchPage = usePaginatedQuery(
    api.cabinets.switchesPage,
    cabinetId ? { cabinetId } : "skip",
    { initialNumItems: PAGE_SIZE },
  );
  const record = useMutation(api.readings.record);
  const eligibleSwitches = switchPage.results.filter(
    (item) => item.status === "active" && item.billingMode === "consumption",
  );
  const selectedSwitch = eligibleSwitches.find((item) => item._id === selectedSwitchId) ?? null;
  const parsedValue = parseManualReadingValue(currentValue);

  const moveMonth = (delta: number) => {
    const next = new Date(year, month - 1 + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth() + 1);
    setError(null);
    setNotice(null);
  };

  const submit = async () => {
    if (!selectedSwitch || parsedValue === null) return;
    setError(null);
    setNotice(null);
    try {
      await record({ switchId: selectedSwitch._id, year, month, currValue: parsedValue });
      setNotice(`Reading saved for ${selectedSwitch.code}. Previous value and usage were calculated from meter history.`);
      setCurrentValue("");
    } catch (cause) {
      setError(friendlyError(cause));
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title="Manual meter reading"
          caption="Enter the meter value directly. No photo is needed."
        />

        {cabinetId ? (
          <View style={styles.cabinetCard}>
            <Text style={styles.fieldLabel}>Cabinet</Text>
            <Text style={styles.cabinetTitle}>
              {cabinet?.name ?? "Loading cabinet…"}
            </Text>
            {cabinet?.code ? <Text style={styles.caption}>{cabinet.code}</Text> : null}
          </View>
        ) : (
          <Text style={styles.error}>Open this screen from Cabinets after selecting an electricity cabinet.</Text>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Choose a consumption switch</Text>
          {switchPage.status === "LoadingFirstPage" ? (
            <Text style={styles.caption}>Loading cabinet switches…</Text>
          ) : eligibleSwitches.length === 0 ? (
            <Text style={styles.caption}>No active consumption switches are available in this cabinet.</Text>
          ) : eligibleSwitches.map((item) => (
            <Pressable
              key={item._id}
              accessibilityRole="radio"
              accessibilityState={{ selected: selectedSwitchId === item._id }}
              onPress={() => {
                setSelectedSwitchId(item._id);
                setError(null);
                setNotice(null);
              }}
              style={[styles.switchRow, selectedSwitchId === item._id && styles.switchSelected]}
            >
              <View style={styles.switchText}>
                <Text style={styles.switchTitle}>{item.code} · {item.type}</Text>
                <Text style={styles.caption}>{item.clientName} · {item.clientCode}</Text>
                {item.latestReading ? (
                  <Text style={styles.caption}>
                    Latest: {monthLabel(item.latestReading.year, item.latestReading.month)} · {item.latestReading.currValue}
                  </Text>
                ) : <Text style={styles.caption}>No previous reading</Text>}
              </View>
              <Ionicons
                name={selectedSwitchId === item._id ? "radio-button-on" : "radio-button-off"}
                size={20}
                color={selectedSwitchId === item._id ? color.accent : color.textDim}
              />
            </Pressable>
          ))}
          {switchPage.status === "CanLoadMore" || switchPage.status === "LoadingMore" ? (
            <Button
              title={switchPage.status === "LoadingMore" ? "Loading switches…" : "Load more switches"}
              variant="outline"
              disabled={switchPage.status === "LoadingMore"}
              onPress={() => switchPage.loadMore(PAGE_SIZE)}
            />
          ) : null}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Billing month</Text>
          <View style={styles.monthRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => moveMonth(-1)} style={styles.monthButton}>
              <Ionicons name="chevron-back" size={20} color={color.text} />
            </Pressable>
            <Text style={styles.monthTitle}>{monthLabel(year, month)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => moveMonth(1)} style={styles.monthButton}>
              <Ionicons name="chevron-forward" size={20} color={color.text} />
            </Pressable>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.fieldLabel}>Current meter value</Text>
          <TextInput
            value={currentValue}
            onChangeText={(value) => {
              setCurrentValue(value);
              setError(null);
              setNotice(null);
            }}
            keyboardType="number-pad"
            inputMode="numeric"
            placeholder="Enter the number shown on the meter"
            placeholderTextColor={color.textDim}
            style={styles.input}
            accessibilityLabel="Current meter value"
          />
          <Text style={styles.caption}>Enter the meter’s whole-number display. The app calculates usage from the prior reading.</Text>
        </View>

        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {notice ? <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text> : null}
        <Button
          title="Save meter reading"
          icon="checkmark"
          disabled={!cabinetId || !selectedSwitch || parsedValue === null || switchPage.status === "LoadingFirstPage"}
          onPress={() => void submit()}
        />
      </ScrollView>
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: color.bg },
    content: { padding: space.lg, gap: space.lg, paddingBottom: 120 },
    cabinetCard: { backgroundColor: color.card, borderColor: color.border, borderWidth: 1, borderRadius: surface.card, padding: space.lg, gap: space.xs },
    fieldLabel: { ...type.label, color: color.textDim, fontWeight: "600" },
    cabinetTitle: { ...type.cardTitle, color: color.text },
    section: { gap: space.sm },
    sectionTitle: { ...type.sectionTitle, color: color.text },
    caption: { ...type.caption, color: color.textDim },
    switchRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 68, borderRadius: surface.field, borderWidth: 1, borderColor: color.border, backgroundColor: color.card, padding: space.md },
    switchSelected: { borderColor: color.accent, backgroundColor: color.inputBg },
    switchText: { flex: 1, minWidth: 0, gap: 2 },
    switchTitle: { ...type.rowTitle, color: color.text, fontWeight: "700" },
    monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    monthButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 12, borderWidth: 1, borderColor: color.border, backgroundColor: color.card },
    monthTitle: { ...type.rowTitle, color: color.text },
    input: { minHeight: 52, borderRadius: surface.field, borderWidth: 1, borderColor: color.border, backgroundColor: color.inputBg, color: color.text, ...type.body, paddingHorizontal: space.lg },
    error: { ...type.caption, color: color.rose, lineHeight: 20 },
    notice: { ...type.caption, color: color.green, lineHeight: 20 },
  });
}
