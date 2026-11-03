import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/money";
import { Chip } from "@/ui/Chip";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";

export type UploadRowData = import("convex/server").FunctionReturnType<
  typeof api.aiReading.listUploads
>[number];

export const UploadRow = memo(function UploadRow({ upload }: { upload: UploadRowData }) {
  const { color, styles } = useUiTheme(createStyles);
  const statuses: Record<string, { label: string; tone: string }> = {
    failed: { label: "Failed", tone: color.rose },
    processing: { label: "Processing", tone: color.blue },
    done: { label: "Done", tone: color.green },
    pending: { label: "Pending", tone: color.amber },
    review: { label: "Review", tone: color.amber },
  };
  const status = statuses[upload.status] ?? { label: upload.status, tone: color.textDim };
  const period = `${upload.year}/${String(upload.month).padStart(2, "0")}`;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title} numberOfLines={1}>
            {period} · upload
          </Text>
          <Text style={styles.time}>{timeAgo(upload.createdAt)}</Text>
        </View>
        <Chip
          label={upload.status === "done" ? `${upload.readingsCreated ?? 0} readings` : status.label}
          tone={status.tone}
        />
      </View>

      {upload.status === "processing" ? (
        <View style={styles.progress}>
          <View style={styles.progressFill} />
        </View>
      ) : null}

      {upload.error ? (
        // Full message — never truncated: operators need the real reason.
        <Text style={styles.error}>{upload.error}</Text>
      ) : null}
    </View>
  );
});

export function UploadsEmpty() {
  const { styles } = useUiTheme(createStyles);
  return (
    <View style={styles.card}>
      <Text style={styles.time}>No uploads yet</Text>
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.lg,
    gap: space.sm,
  },
  header: { flexDirection: "row", alignItems: "center", gap: space.md },
  headerText: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 15, fontWeight: "700", color: color.text },
  time: { ...type.caption, color: color.textDim },
  progress: {
    height: 3,
    borderRadius: 2,
    backgroundColor: color.track,
    overflow: "hidden",
  },
  progressFill: { width: "40%", height: 3, borderRadius: 2, backgroundColor: color.blue },
  error: {
    fontSize: 12,
    lineHeight: 18,
    color: color.rose,
    backgroundColor: withAlpha(color.rose, 0.1),
    borderRadius: 12,
    padding: 12,
  },
  });
}
