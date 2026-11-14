import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { usePaginatedQuery } from "convex/react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { api, type Id } from "@/lib/api";
import { cabinetListInsets, cabinetTabBarInset } from "@/features/cabinet-locations/layout";
import { cabinetManualReadingRoute } from "@/features/cabinet-locations/navigation";
import { Button } from "@/ui/Button";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { useUiTheme, space, surface, type, type UiColors } from "@/ui/theme";

const PAGE_SIZE = 25;

/** Cabinet hub for field teams: choose once, then scan a meter or edit location. */
export default function CabinetsRoute() {
  const { color, styles } = useUiTheme(createStyles);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedId, setSelectedId] = useState<Id<"cabinets"> | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const cabinets = usePaginatedQuery(
    api.cabinets.directoryPage,
    { search: searchQuery || undefined, kind: "electricity", includeDeviceCounts: false },
    { initialNumItems: PAGE_SIZE },
  );
  const selected = cabinets.results.find((cabinet) => cabinet._id === selectedId);

  return (
    <View style={[styles.screen, { paddingBottom: cabinetTabBarInset() }]}>
      <FlatList
        data={cabinets.results}
        keyExtractor={(item) => item._id}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.content, cabinetListInsets(insets.top, insets.bottom)]}
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenHeader title="Cabinets" caption="Search a cabinet, then choose an action." />
            <View style={styles.searchWrap}>
              <Ionicons name="search" size={18} color={color.textDim} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search cabinet code or name"
                placeholderTextColor={color.textDim}
                style={styles.search}
                accessibilityLabel="Search cabinets"
                autoCorrect={false}
                autoCapitalize="none"
              />
              {search ? <Pressable onPress={() => setSearch("")} accessibilityRole="button" accessibilityLabel="Clear search"><Text style={styles.clear}>Clear</Text></Pressable> : null}
            </View>
            {selected ? (
              <View style={styles.selectedCard}>
                <Text style={styles.sectionTitle}>Selected cabinet</Text>
                <Text style={styles.cabinetName}>{selected.code} · {selected.name}</Text>
                <Text style={styles.caption}>{[selected.zone, selected.location].filter(Boolean).join(" — ") || "No address recorded"}</Text>
                <View style={styles.actions}>
                  <Button
                    title="Take meter photo"
                    icon="camera"
                    onPress={() => router.push({ pathname: "./meter-scan", params: { cabinetId: selected._id } })}
                    style={{ flex: 1 }}
                  />
                  <Button
                    title="Update location"
                    icon="location"
                    variant="outline"
                    onPress={() => router.push({ pathname: "./cabinet-locations", params: { cabinetId: selected._id } })}
                    style={{ flex: 1 }}
                  />
                </View>
                <Button
                  title="Enter meter reading manually"
                  icon="create-outline"
                  variant="outline"
                  onPress={() => router.push(cabinetManualReadingRoute(selected._id))}
                />
              </View>
            ) : (
              <View style={styles.hint}><Text style={styles.caption}>Select a cabinet to choose an action.</Text></View>
            )}
            <Text style={styles.sectionTitle}>Electricity cabinets</Text>
            {cabinets.status === "LoadingFirstPage" ? <Text style={styles.caption}>Loading cabinets…</Text> : null}
          </View>
        }
        renderItem={({ item }) => {
          const active = item._id === selectedId;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${item.code}, ${item.name}${item.gpsLat !== undefined && item.gpsLng !== undefined ? ", location set" : ", location not set"}`}
              onPress={() => setSelectedId(item._id)}
              style={[styles.row, active && styles.rowSelected]}
            >
              <View style={styles.rowText}>
                <Text style={styles.cabinetName} numberOfLines={1}>{item.code} · {item.name}</Text>
                <Text style={styles.caption} numberOfLines={1}>{[item.zone, item.location].filter(Boolean).join(" — ") || "No address recorded"}</Text>
              </View>
              <Ionicons name={active ? "checkmark-circle" : "chevron-forward"} size={20} color={active ? color.accent : color.textDim} />
            </Pressable>
          );
        }}
        ListEmptyComponent={cabinets.status !== "LoadingFirstPage" ? <Text style={styles.empty}>No matching cabinets.</Text> : null}
        onEndReached={() => { if (cabinets.status === "CanLoadMore") cabinets.loadMore(PAGE_SIZE); }}
        onEndReachedThreshold={0.4}
        ListFooterComponent={cabinets.status === "LoadingMore" ? <Text style={styles.footer}>Loading more…</Text> : null}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
      />
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: color.bg },
    content: { paddingHorizontal: space.lg, gap: space.sm },
    header: { gap: space.md, marginBottom: space.md },
    searchWrap: { minHeight: 48, borderRadius: surface.field, borderWidth: 1, borderColor: color.border, backgroundColor: color.inputBg, paddingHorizontal: space.md, flexDirection: "row", alignItems: "center", gap: space.sm },
    search: { flex: 1, minWidth: 0, color: color.text, ...type.body, paddingVertical: space.sm },
    clear: { color: color.accent, ...type.caption, fontWeight: "700" },
    selectedCard: { backgroundColor: color.card, borderWidth: 1, borderColor: color.border, borderRadius: surface.card, padding: space.lg, gap: space.sm },
    hint: { borderRadius: surface.field, backgroundColor: color.card, padding: space.md },
    sectionTitle: { ...type.sectionTitle, color: color.text },
    cabinetName: { ...type.rowTitle, color: color.text, fontWeight: "700", flexShrink: 1 },
    caption: { ...type.caption, color: color.textDim },
    actions: { flexDirection: "row", gap: space.sm, marginTop: space.xs },
    row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 64, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: surface.field, backgroundColor: color.card },
    rowSelected: { borderWidth: 1, borderColor: color.accent },
    rowText: { flex: 1, minWidth: 0, gap: space.xs },
    separator: { height: space.sm },
    empty: { ...type.body, color: color.textDim, textAlign: "center", padding: space.xl },
    footer: { ...type.caption, color: color.textDim, textAlign: "center", padding: space.md },
  });
}
