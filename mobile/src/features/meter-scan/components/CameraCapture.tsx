import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { CameraView } from "expo-camera";
import type { CameraView as CameraViewType } from "expo-camera";
import { Ionicons } from "@expo/vector-icons";
import { useUiTheme, space, type UiColors } from "@/ui/theme";

interface Props {
  open: boolean;
  onCancel: () => void;
  onCapture: (uri: string) => void;
}

/** Full-screen camera with a shutter. Kept isolated so it unmounts cleanly. */
export function CameraCapture({ open, onCancel, onCapture }: Props) {
  const { styles } = useUiTheme(createStyles);
  const camRef = useRef<CameraViewType | null>(null);
  const [shooting, setShooting] = useState(false);

  const shoot = async () => {
    if (!camRef.current || shooting) return;
    setShooting(true);
    try {
      const result = await camRef.current.takePictureAsync({
        quality: 0.85,
        imageType: "jpg",
        exif: false,
      });
      if (result?.uri) onCapture(result.uri);
    } finally {
      setShooting(false);
    }
  };

  if (!open) return null;

  return (
    <View style={styles.wrap}>
      <CameraView ref={camRef} style={styles.camera} facing="back" />
      <View style={styles.bar}>
        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Cancel camera"
          style={styles.sideButton}
        >
          <Ionicons name="close" size={22} color="#FFFFFF" />
        </Pressable>

        {shooting ? (
          <ActivityIndicator color="#FFFFFF" size="large" />
        ) : (
          <Pressable
            onPress={() => void shoot()}
            accessibilityRole="button"
            accessibilityLabel="Take photo"
            style={styles.shutter}
          >
            <View style={styles.shutterInner} />
          </Pressable>
        )}

        <View style={styles.sideButton} />
      </View>
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "#000000" },
  camera: { flex: 1 },
  bar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.xl,
    paddingVertical: space.xl,
    paddingBottom: space.xxl,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sideButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
  },
  shutter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 4,
    borderColor: "rgba(255,255,255,0.85)",
    alignItems: "center",
    justifyContent: "center",
  },
  shutterInner: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: color.accent,
  },
  });
}
