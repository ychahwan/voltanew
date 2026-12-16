import { useEffect, useState } from "react";
import {
  FlatList,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Location from "expo-location";
import { useMutation, usePaginatedQuery } from "convex/react";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { api, type Id } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { readCurrentCabinetLocation, LocationPermissionDeniedError, type CabinetCoordinates } from "@/features/cabinet-locations/current-location";
import { cabinetListInsets, cabinetTabBarInset } from "@/features/cabinet-locations/layout";
import { cabinetMeterPhotoRoute } from "@/features/cabinet-locations/navigation";
import { Button } from "@/ui/Button";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { useUiTheme, space, surface, type, type UiColors, withAlpha } from "@/ui/theme";

const PAGE_SIZE = 25;

export default function CabinetLocationsRoute() {
  const { color, styles } = useUiTheme(createStyles);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ cabinetId?: string }>();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedId, setSelectedId] = useState<Id<"cabinets"> | null>(
    typeof params.cabinetId === "string" ? params.cabinetId as Id<"cabinets"> : null,
  );
  const [draft, setDraft] = useState<CabinetCoordinates | null>(null);
  const [locationBusy, setLocationBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const cabinets = usePaginatedQuery(
    api.cabinets.directoryPage,
    { search: searchQuery || undefined, kind: "electricity", includeDeviceCounts: false },
    { initialNumItems: PAGE_SIZE },
  );
  const saveLocation = useMutation(api.cabinets.setGpsLocation);
  const selected = cabinets.results.find((cabinet) => cabinet._id === selectedId);

  const chooseCabinet = (id: Id<"cabinets">) => {
    setSelectedId(id);
    setDraft(null);
    setError(null);
    setNotice(null);
  };

  const readLocation = async () => {
    setLocationBusy(true);
    setError(null);
    setNotice(null);
    try {
      const coords = await readCurrentCabinetLocation({
        requestForegroundPermission: async () => {
          const permission = await Location.requestForegroundPermissionsAsync();
          return { granted: permission.granted, canAskAgain: permission.canAskAgain };
        },
        readPosition: async () => Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      });
      setDraft(coords);
    } catch (cause) {
      if (cause instanceof LocationPermissionDeniedError) {
        setError(cause.canAskAgain
          ? "Location permission is needed to read the phone's position. Allow it and try again."
          : "Location permission is disabled for Volta. Open settings to allow location while using the app.");
        if (!cause.canAskAgain) void Linking.openSettings();
      } else {
        setError(friendlyError(cause));
      }
    } finally {
      setLocationBusy(false);
    }
  };

  const save = async () => {
    if (!selected || !draft) return;
    setSaveBusy(true);
    setError(null);
    setNotice(null);
    try {
      const changed = await saveLocation({ id: selected._id, gpsLat: draft.gpsLat, gpsLng: draft.gpsLng });
      setNotice(changed ? `Location saved for ${selected.code}.` : `${selected.code} already has these coordinates.`);
      setDraft(null);
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setSaveBusy(false);
    }
  };

  const loadingFirstPage = cabinets.status === "LoadingFirstPage";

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
            <ScreenHeader title="Cabinet locations" caption="Set a cabinet's map position from the field." />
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
                {selected.gpsLat !== undefined && selected.gpsLng !== undefined ? (
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel="Open cabinet location in maps"
                    onPress={() => {
                      const { gpsLat, gpsLng } = selected;
                      const q = `${gpsLat},${gpsLng}`;
                      const url = Platform.OS === "ios"
                        ? `http://maps.apple.com/?ll=${q}&q=${encodeURIComponent(selected.code)}`
                        : `geo:${q}?q=${q}(${encodeURIComponent(selected.code)})`;
                      void Linking.openURL(url).catch(() =>
                        Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`).catch(() => {}),
                      );
                    }}
                    style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                  >
                    <Ionicons name="map" size={16} color={color.text} />
                    <Text style={[styles.coordinateText, { textDecorationLine: "underline" }]}>Saved: {selected.gpsLat.toFixed(6)}, {selected.gpsLng.toFixed(6)} · Open in Maps</Text>
                  </Pressable>
                ) : <Text style={styles.caption}>No coordinates saved yet</Text>}
                {draft ? <Text style={styles.coordinateText}>New position: {draft.gpsLat.toFixed(6)}, {draft.gpsLng.toFixed(6)}{draft.accuracy === null ? "" : ` · ±${Math.round(draft.accuracy)} m`}</Text> : null}
                <View style={styles.actions}>
                  <Button title="Read GPS" accessibilityLabel="Use current phone location" icon="navigate" variant="outline" loading={locationBusy} onPress={() => void readLocation()} style={{ flex: 1 }} />
                  <Button title="Save location" icon="checkmark" loading={saveBusy} disabled={!draft} onPress={() => void save()} style={{ flex: 1 }} />
                </View>
                <Button
                  title="Take meter photo"
                  icon="camera"
                  variant="outline"
                  accessibilityLabel={`Take meter photo for ${selected.code}`}
                  onPress={() => router.push(cabinetMeterPhotoRoute(selected._id))}
                />
                <Text style={styles.caption}>Location is read only after you tap the button. Volta does not track in the background.</Text>
              </View>
            ) : (
              <View style={styles.hint}><Text style={styles.caption}>Choose an electricity cabinet below to set its position.</Text></View>
            )}
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            {notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}
            <Text style={styles.sectionTitle}>Cabinets</Text>
            {loadingFirstPage ? <Text style={styles.caption}>Loading cabinets…</Text> : null}
          </View>
        }
        renderItem={({ item }) => {
          const active = item._id === selectedId;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${item.code}, ${item.name}${item.gpsLat !== undefined && item.gpsLng !== undefined ? ", location set" : ", location not set"}`}
              onPress={() => chooseCabinet(item._id)}
              style={[styles.row, active && styles.rowSelected]}
            >
              <View style={styles.rowText}>
                <Text style={styles.cabinetName} numberOfLines={1}>{item.code} · {item.name}</Text>
                <Text style={styles.caption} numberOfLines={1}>{[item.zone, item.location].filter(Boolean).join(" — ") || "No address recorded"}</Text>
              </View>
              <Ionicons name={item.gpsLat !== undefined && item.gpsLng !== undefined ? "location" : "location-outline"} size={20} color={active ? color.accent : color.textDim} />
            </Pressable>
          );
        }}
        ListEmptyComponent={!loadingFirstPage ? <Text style={styles.empty}>No matching cabinets.</Text> : null}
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
    coordinateText: { ...type.caption, color: color.text, fontVariant: ["tabular-nums"] },
    actions: { flexDirection: "row", gap: space.sm, marginTop: space.xs },
    row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 64, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: surface.field, backgroundColor: color.card },
    rowSelected: { borderWidth: 1, borderColor: color.accent },
    rowText: { flex: 1, minWidth: 0, gap: space.xs },
    separator: { height: space.sm },
    empty: { ...type.body, color: color.textDim, textAlign: "center", padding: space.xl },
    footer: { ...type.caption, color: color.textDim, textAlign: "center", padding: space.md },
    error: { ...type.body, color: color.rose, padding: space.md, backgroundColor: withAlpha(color.rose, 0.1), borderRadius: surface.field },
    notice: { ...type.body, color: color.green, padding: space.md, backgroundColor: withAlpha(color.green, 0.1), borderRadius: surface.field },
  });
}
