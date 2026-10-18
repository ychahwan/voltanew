import { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useQuery } from "convex/react";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import type { CameraView as CameraViewType } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { Button, Card, Chip, Empty, ErrorText, Loading, ScreenHeader, SectionTitle, statusTone } from "@/components/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { typeScale, radius } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { monthLabel, timeAgo } from "@/lib/money";
import { prepareMeterImage, uploadMeterPhoto } from "@/lib/upload";
import { friendlyError } from "@/lib/errors";

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

/**
 * Meter scan — the field operator's core screen.
 * 1. Capture (or pick) a cabinet photo
 * 2. Tag it to a cabinet + billing month
 * 3. Upload through the same Convex pipeline the web app uses
 * 4. Gemini (server-side) extracts readings; status updates in realtime.
 */
export default function Scan() {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const [perm, requestPerm] = useCameraPermissions();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [cabinetId, setCabinetId] = useState<string | null>(null);
  const [month, setMonth] = useState<number>(new Date().getMonth() + 1);
  const [year] = useState<number>(new Date().getFullYear());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cabQuery, setCabQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);

  const cabinets = useQuery(api.cabinets.list, { kind: "electricity" });
  const uploads = useQuery(api.aiReading.listUploads, {});

  const recent = useMemo(() => (uploads ?? []).slice(0, 8), [uploads]);
  const selectedCabinet = useMemo(
    () => (cabinets ?? []).find((c) => c._id === cabinetId) ?? null,
    [cabinets, cabinetId],
  );
  // Smart picker: search-as-you-type over code/name/zone/location, capped page.
  const cabMatches = useMemo(() => {
    const q = cabQuery.trim().toLowerCase();
    const all = cabinets ?? [];
    if (!q) return all.slice(0, 12);
    const parts = q.split(/\s+/);
    return all
      .filter((c) => {
        const hay = `${c.code} ${c.name} ${c.zone ?? ""} ${c.location ?? ""}`.toLowerCase();
        return parts.every((p) => hay.includes(p));
      })
      .slice(0, 12);
  }, [cabinets, cabQuery]);

  if (perm === undefined || perm === null || cabinets === undefined) {
    return <Loading label="Preparing scanner…" />;
  }

  if (!perm.granted) {
    // insets.top clears the status bar; +64 also clears the floating profile
    // chip (top 14 + height 38 + gap), so the card's corner never sits under it.
    return (
      <ScrollView contentContainerStyle={[s.padWrap, { paddingTop: 64 + insets.top, paddingBottom: 120 }]}>
        <Card>
          <Text style={[s.permTitle, { color: t.text }]}>Camera access needed</Text>
          <Text style={[s.permBody, { color: t.textMuted }]}>
            To read meters, photograph the cabinet. Photos are uploaded only
            when you submit them.
          </Text>
          <Button title="Grant camera access" onPress={() => void requestPerm()} />
        </Card>
      </ScrollView>
    );
  }

  const reset = () => {
    setPhoto(null);
    setError(null);
  };

  const pickFromLibrary = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
      exif: false, // strip GPS metadata — privacy on shared devices
    });
    if (!res.canceled && res.assets[0]) {
      setPhoto(res.assets[0].uri);
      setError(null);
    }
  };

  const submit = async () => {
    if (!photo || !cabinetId) return;
    setBusy(true);
    setError(null);
    try {
      const prepared = await prepareMeterImage(photo);
      await uploadMeterPhoto(prepared.uri, prepared.mimeType, {
        cabinetId,
        year,
        month,
      });
      Alert.alert("Uploaded", "The office will see readings extracted from this photo shortly.");
      reset();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 16 + insets.top, gap: 14, paddingBottom: 120 }}>
      <ScreenHeader title="Meter scan" />

      {/* 1 — Photo */}
      <Card>
        <SectionTitle>1 · Photo</SectionTitle>
        {photo ? (
          <View style={{ gap: 10 }}>
            <Image source={{ uri: photo }} style={s.preview} resizeMode="cover" />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button title="Retake" variant="outline" small onPress={reset} />
              <Button title="Library" variant="ghost" small onPress={() => void pickFromLibrary()} />
            </View>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={[s.muted, { color: t.textMuted }]}>
              Frame the meter panel so every switch label and number is legible.
            </Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button title="Open camera" onPress={() => setCameraOpen(true)} />
              <Button title="Library" variant="outline" onPress={() => void pickFromLibrary()} />
            </View>
          </View>
        )}
      </Card>

      {/* 2 — Tag */}
      <Card>
        <SectionTitle>2 · Tag</SectionTitle>
        <Text style={s.muted}>Cabinet</Text>
        <Pressable
          style={[s.pickerBtn, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}
          onPress={() => setPickerOpen(true)}
        >
          <Ionicons name="search-outline" size={16} color={t.textMuted} />
          <Text
            style={[s.pickerBtnText, { color: t.text }, !selectedCabinet && { color: t.textMuted }]}
            numberOfLines={1}
          >
            {selectedCabinet
              ? `${selectedCabinet.code} · ${selectedCabinet.name}`
              : `Search ${(cabinets ?? []).length} cabinets…`}
          </Text>
          <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
        </Pressable>
        {selectedCabinet ? (
          <View style={s.pickedRow}>
            <Chip
              label={`${selectedCabinet.code} selected`}
              tone="success"
              icon="checkmark-circle"
            />
            <Text
              onPress={() => setCabinetId(null)}
              style={[s.pickerClear, { color: t.auroraA }]}
            >
              Change
            </Text>
          </View>
        ) : null}

        <Text style={[s.muted, { color: t.textMuted }]}>Billing month</Text>
        <View style={s.chipWrap}>
          {MONTHS.map((m) => (
            <PressableChip
              key={m}
              label={monthLabel(year, m).split(" ")[0]}
              active={month === m}
              onPress={() => setMonth(m)}
            />
          ))}
        </View>
      </Card>

      {/* 3 — Submit */}
      <Card>
        <SectionTitle>3 · Submit</SectionTitle>
        {!photo ? (
          <Text style={[s.muted, { color: t.textMuted }]}>Take a photo first.</Text>
        ) : !cabinetId ? (
          <Text style={[s.muted, { color: t.textMuted }]}>Pick the cabinet this meter belongs to.</Text>
        ) : (
          <Button
            title={`Upload for ${monthLabel(year, month)}`}
            onPress={() => void submit()}
            loading={busy}
            disabled={busy}
          />
        )}
        {error ? <ErrorText>{error}</ErrorText> : null}
        <Text style={[s.fine, { color: t.textMuted }]}>
          Photos are compressed on-device. The office's AI reads the values and
          creates the readings — you don't type anything.
        </Text>
      </Card>

      {/* Recent uploads */}
      <View style={{ gap: 8 }}>
        <SectionTitle>Recent uploads</SectionTitle>
        {recent.length === 0 ? (
          <Empty text="No uploads yet." />
        ) : (
          recent.map((u) => (
            <Card key={u._id}>
              <View style={s.uploadRow}>
                <View style={{ flexShrink: 1, gap: 2 }}>
                  <Text style={[s.uploadTitle, { color: t.text }]}>
                    {u.year}/{String(u.month).padStart(2, "0")} · upload
                  </Text>
                  <Text style={[s.ago, { color: t.textMuted }]}>{timeAgo(u.createdAt)}</Text>
                </View>
                <Chip
                  label={u.status === "done" ? `${u.readingsCreated ?? 0} readings` : u.status}
                  tone={statusTone(u.status)}
                />
              </View>
              {u.error ? <Text style={[s.uploadErr, { color: t.danger }]}>{u.error}</Text> : null}
            </Card>
          ))
        )}
      </View>

      {/* Cabinet picker modal — search + select, never a raw 1000-item list */}
      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={[s.pickerBackdrop, { backgroundColor: t.modalBackdrop }]} onPress={() => setPickerOpen(false)}>
          <Pressable style={[s.pickerSheet, { backgroundColor: t.surface, borderColor: t.border }]} onPress={() => {}}>
            <Text style={[s.pickerTitle, { color: t.text }]}>Select cabinet</Text>
            <View style={[s.pickerSearchWrap, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}>
              <Ionicons name="search-outline" size={17} color={t.textMuted} />
              <TextInput
                value={cabQuery}
                onChangeText={setCabQuery}
                placeholder="Code, name, zone or street…"
                placeholderTextColor={t.textMuted}
                style={[s.pickerInput, { color: t.text }]}
                autoFocus
                autoCorrect={false}
                autoCapitalize="none"
              />
              {cabQuery ? (
                <Text onPress={() => setCabQuery("")} style={[s.pickerClear, { color: t.auroraA }]}>
                  Clear
                </Text>
              ) : null}
            </View>
            <ScrollView style={{ maxHeight: 380 }} keyboardShouldPersistTaps="handled">
              {cabMatches.length === 0 ? (
                <Text style={s.pickerEmpty}>No cabinets match “{cabQuery}”.</Text>
              ) : (
                cabMatches.map((c) => (
                  <Pressable
                    key={c._id}
                    style={[
                      s.pickerRow,
                      cabinetId === c._id && { backgroundColor: t.primarySoft },
                    ]}
                    onPress={() => {
                      setCabinetId(c._id);
                      setPickerOpen(false);
                      setCabQuery("");
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[s.pickerRowTitle, { color: t.text }]}>
                        {c.code} · {c.name}
                      </Text>
                      <Text style={[s.pickerRowSub, { color: t.textMuted }]} numberOfLines={1}>
                        {[c.zone, c.location].filter(Boolean).join(" — ") || "No location"}
                      </Text>
                    </View>
                    {cabinetId === c._id ? (
                      <Ionicons name="checkmark-circle" size={20} color={t.auroraA} />
                    ) : null}
                    {/* selected marker colored from the live palette */}
                  </Pressable>
                ))
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Camera modal */}
      <Modal visible={cameraOpen} animationType="slide">
        <View style={{ flex: 1, backgroundColor: "#000" }}>
          <CameraCapture
            open={cameraOpen}
            onCancel={() => setCameraOpen(false)}
            onCapture={(uri) => {
              setCameraOpen(false);
              setPhoto(uri);
              setError(null);
            }}
          />
        </View>
      </Modal>
    </ScrollView>
  );
}

/** Full-screen camera with shutter. Isolated so the camera unmounts cleanly. */
function CameraCapture({
  open,
  onCancel,
  onCapture,
}: {
  open: boolean;
  onCancel: () => void;
  onCapture: (uri: string) => void;
}) {
  const camRef = useRef<CameraViewType | null>(null);
  const [shooting, setShooting] = useState(false);

  const shoot = async () => {
    if (!camRef.current || shooting) return;
    setShooting(true);
    try {
      const res = await camRef.current.takePictureAsync({
        quality: 0.85,
        imageType: "jpg",
        exif: false,
      });
      if (res?.uri) onCapture(res.uri);
    } finally {
      setShooting(false);
    }
  };

  if (!open) return null;
  return (
    <View style={{ flex: 1 }}>
      <CameraView ref={camRef} style={{ flex: 1 }} facing="back" />
      <View style={s.cameraBar}>
        <Button title="Cancel" variant="outline" onPress={onCancel} />
        <View style={s.shutterSpacer} />
        {shooting ? (
          <ActivityIndicator color="#fff" size="large" />
        ) : (
          <Text onPress={() => void shoot()} style={s.shutter}>
            ●
          </Text>
        )}
        <View style={s.shutterSpacer} />
        <View style={{ width: 86 }} />
      </View>
    </View>
  );
}

function PressableChip({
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
        s.chip,
        { color: t.text, borderColor: t.border, backgroundColor: t.surfaceAlt },
        active && { color: t.onPrimary, backgroundColor: t.primary, borderColor: t.primary },
      ]}
      numberOfLines={1}
    >
      {label}
    </Text>
  );
}

const s = StyleSheet.create({
  padWrap: { padding: 16, gap: 14 },
  permTitle: { fontSize: typeScale.lg, fontWeight: "800" },
  permBody: { fontSize: typeScale.sm, lineHeight: 20 },
  muted: { fontSize: typeScale.sm },
  fine: { fontSize: typeScale.xs, lineHeight: 16 },
  preview: { width: "100%", height: 220, borderRadius: radius.md, backgroundColor: "#000" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4, marginBottom: 12 },
  pickerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginVertical: 6,
  },
  pickerBtnText: { flex: 1, fontSize: typeScale.sm, fontWeight: "600" },
  pickedRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 },
  pickerClear: { fontSize: typeScale.sm, fontWeight: "700" },
  pickerBackdrop: {
    flex: 1,
    justifyContent: "center",
    padding: 20,
  },
  pickerSheet: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  pickerTitle: { fontSize: typeScale.lg, fontWeight: "800" },
  pickerSearchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
  },
  pickerInput: { flex: 1, fontSize: typeScale.md, paddingVertical: 11 },
  pickerEmpty: { fontSize: typeScale.sm, paddingVertical: 18, textAlign: "center" },
  pickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: radius.sm,
  },
  pickerRowTitle: { fontSize: typeScale.sm, fontWeight: "700" },
  pickerRowSub: { fontSize: typeScale.xs, marginTop: 1 },
  chip: {
    fontSize: typeScale.sm,
    fontWeight: "600",
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
    overflow: "hidden",
    maxWidth: "100%" as const,
  },
  uploadRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  uploadTitle: { fontSize: typeScale.sm, fontWeight: "700" },
  uploadErr: { fontSize: typeScale.xs, marginTop: 4 },
  ago: { fontSize: typeScale.xs },
  cameraBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 18,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  shutterSpacer: { width: 86 },
  shutter: {
    color: "#fff",
    fontSize: 54,
    lineHeight: 62,
    textAlign: "center",
    width: 86,
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowRadius: 8,
  },
});
