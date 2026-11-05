import { useEffect, useRef, useState } from "react";
import { Linking, Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { QueryBoundary } from "@/components/QueryBoundary";
import { Loading } from "@/components/ui";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { useLocalSearchParams } from "expo-router";
import { Section } from "@/ui/Section";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";
import { useMeterScanForm } from "@/features/meter-scan/useMeterScanForm";
import { StepCard } from "@/features/meter-scan/components/StepCard";
import { PhotoStep } from "@/features/meter-scan/components/PhotoStep";
import { TagStep } from "@/features/meter-scan/components/TagStep";
import { SubmitStep } from "@/features/meter-scan/components/SubmitStep";
import { UploadRow, UploadsEmpty } from "@/features/meter-scan/components/UploadRow";
import { CabinetPicker } from "@/features/meter-scan/components/CabinetPicker";
import { CameraCapture } from "@/features/meter-scan/components/CameraCapture";
import type { Id } from "@/lib/api";

/**
 * Meter scan — photo → cabinet + month → upload. Camera capture, on-device
 * compression, cabinet search and the Convex upload pipeline are unchanged
 * (`lib/upload.ts`); this screen only composes the new step UI.
 */
export default function ScanRoute() {
  return (
    <QueryBoundary>
      <MeterScan />
    </QueryBoundary>
  );
}

function MeterScan() {
  const { color, styles } = useUiTheme(createStyles);
  const params = useLocalSearchParams<{ cabinetId?: string }>();
  const initialCabinetId = typeof params.cabinetId === "string"
    ? params.cabinetId as Id<"cabinets">
    : undefined;
  const form = useMeterScanForm(initialCabinetId);
  const insets = useSafeAreaInsets();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  const openCamera = () => {
    if (form.permissionState === "denied") {
      void Linking.openSettings();
      return;
    }
    setCameraOpen(true);
  };

  const submit = async () => {
    const ok = await form.submit();
    if (!ok) return;
    setToast("Upload queued — the office will review it.");
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  };

  if (form.permissionState === "unknown") {
    return (
      <View style={{ flex: 1, backgroundColor: color.bg, paddingTop: insets.top }}>
        <Loading label="Preparing scanner…" />
      </View>
    );
  }

  const recent = (form.uploads ?? []).slice(0, 8);

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: space.lg + insets.top },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader title="Meter scan" caption="Photo in, readings out" />

        {toast ? (
          <View style={styles.toast} accessibilityRole="alert">
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}

        <StepCard
          step={1}
          title="Photo"
          caption="Frame the meter panel so every switch label and number is legible."
          complete={Boolean(form.photo)}
        >
          <PhotoStep
            photo={form.photo}
            preparing={form.preparing}
            photoError={form.photoError}
            permission={form.permissionState}
            onOpenCamera={openCamera}
            onLibrary={() => void form.pickFromLibrary()}
            onRetake={openCamera}
            onRequestPermission={() => void form.requestPermission()}
          />
        </StepCard>

        <StepCard
          step={2}
          title="Tag"
          caption="Which cabinet is this, and for which billing month?"
          complete={Boolean(form.cabinetId)}
        >
          <TagStep
            selected={form.selectedCabinet}
            month={form.month}
            year={form.year}
            onOpenPicker={() => setPickerOpen(true)}
            onClear={() => form.setCabinetId(null)}
            onMonthChange={form.setMonth}
          />
        </StepCard>

        <StepCard
          step={3}
          title="Submit"
          caption="Send the photo for AI reading extraction."
          complete={false}
        >
          <SubmitStep
            hasPhoto={Boolean(form.photo)}
            hasCabinet={Boolean(form.cabinetId)}
            busy={form.busy}
            error={form.error}
            onSubmit={() => void submit()}
          />
        </StepCard>

        <Section title="Recent uploads">
          <View style={styles.uploads}>
            {recent.length === 0 ? (
              <UploadsEmpty />
            ) : (
              recent.map((upload) => <UploadRow key={upload._id} upload={upload} />)
            )}
          </View>
        </Section>
      </ScrollView>

      <CabinetPicker
        visible={pickerOpen}
        selectedId={form.cabinetId}
        onSelect={(id) => {
          form.setCabinetId(id);
          setPickerOpen(false);
        }}
        onClose={() => setPickerOpen(false)}
      />

      <Modal visible={cameraOpen} animationType="slide" onRequestClose={() => setCameraOpen(false)}>
        <CameraCapture
          open={cameraOpen}
          onCancel={() => setCameraOpen(false)}
          onCapture={(uri) => {
            setCameraOpen(false);
            void form.adoptPhoto(uri);
          }}
        />
      </Modal>
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  content: {
    padding: space.lg,
    gap: space.lg,
    paddingBottom: 120,
  },
  uploads: { gap: space.md },
  toast: {
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: withAlpha(color.green, 0.3),
    backgroundColor: withAlpha(color.green, 0.12),
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
  },
  toastText: { ...type.label, color: color.green, fontWeight: "600" },
  });
}
