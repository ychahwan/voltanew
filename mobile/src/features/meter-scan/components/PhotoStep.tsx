import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button } from "@/ui/Button";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";
import type { ScanPhoto } from "../useMeterScanForm";

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

interface Props {
  photo: ScanPhoto | null;
  preparing: boolean;
  photoError: string | null;
  permission: "unknown" | "granted" | "denied";
  onOpenCamera: () => void;
  onLibrary: () => void;
  onRetake: () => void;
  onRequestPermission: () => void;
}

export function PhotoStep({
  photo,
  preparing,
  photoError,
  permission,
  onOpenCamera,
  onLibrary,
  onRetake,
  onRequestPermission,
}: Props) {
  const { color, styles } = useUiTheme(createStyles);
  return (
    <View style={styles.wrap}>
      {photo ? (
        <View>
          <Image source={{ uri: photo.uri }} style={styles.preview} resizeMode="cover" />
          <View style={styles.sizePill}>
            <Ionicons name="checkmark" size={12} color={color.green} />
            <Text style={styles.sizeText}>Compressed to {formatBytes(photo.bytes)}</Text>
          </View>
        </View>
      ) : (
        <Pressable
          onPress={permission === "denied" ? onRequestPermission : onOpenCamera}
          accessibilityRole="button"
          accessibilityLabel="Open camera to photograph the meter panel"
          style={styles.placeholder}
        >
          {preparing ? (
            <ActivityIndicator color={color.accent} />
          ) : (
            <>
              <Ionicons name="image-outline" size={26} color={color.textDim} />
              <Text style={styles.placeholderText}>No photo yet</Text>
            </>
          )}
        </Pressable>
      )}

      {permission === "denied" ? (
        <View style={styles.permissionBox}>
          <Text style={styles.permissionText}>
            Camera access is off. Photos are uploaded only when you submit them.
          </Text>
          <Button title="Open camera settings" variant="outline" onPress={onRequestPermission} />
        </View>
      ) : null}

      {photoError ? <Text style={styles.error}>{photoError}</Text> : null}

      <View style={styles.actions}>
        <Button
          title={photo ? "Retake" : "Open camera"}
          icon="camera"
          onPress={photo ? onRetake : onOpenCamera}
          loading={preparing}
          style={{ flex: 1.4 }}
        />
        <Button title="Library" variant="outline" onPress={onLibrary} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  wrap: { gap: space.md },
  preview: {
    width: "100%",
    height: 150,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bg,
  },
  sizePill: {
    position: "absolute",
    left: space.sm,
    bottom: space.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: surface.pill,
    backgroundColor: withAlpha(color.bg, 0.85),
  },
  sizeText: { fontSize: 11, fontWeight: "700", color: color.green },
  placeholder: {
    height: 150,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: color.border,
    backgroundColor: color.inputBg,
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
  },
  placeholderText: { ...type.body, color: color.textDim },
  permissionBox: { gap: space.sm },
  permissionText: { ...type.caption, color: color.textDim, lineHeight: 18 },
  error: { ...type.caption, color: color.rose },
  actions: { flexDirection: "row", alignItems: "center", gap: space.sm },
  });
}
