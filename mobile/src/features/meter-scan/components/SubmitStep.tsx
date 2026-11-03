import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/ui/Button";
import { useUiTheme, space, type, withAlpha, type UiColors } from "@/ui/theme";

interface Props {
  hasPhoto: boolean;
  hasCabinet: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
}

export function SubmitStep({ hasPhoto, hasCabinet, busy, error, onSubmit }: Props) {
  const { styles } = useUiTheme(createStyles);
  const caption = !hasPhoto
    ? "Take a photo first."
    : !hasCabinet
      ? "Pick a cabinet to continue."
      : "Ready to send.";

  return (
    <View style={styles.wrap}>
      <Text style={[styles.caption, !hasPhoto || !hasCabinet ? null : styles.ready]}>
        {caption}
      </Text>
      <Button
        title="Submit for reading"
        onPress={onSubmit}
        loading={busy}
        disabled={!hasPhoto || !hasCabinet}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Text style={styles.helper}>
        Photos are compressed on-device. The office&apos;s AI reads the values and creates the
        readings — you don&apos;t type anything.
      </Text>
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  wrap: { gap: space.sm },
  caption: { ...type.caption, color: color.textDim },
  ready: { color: color.green, fontWeight: "700" },
  error: {
    ...type.caption,
    color: color.rose,
    backgroundColor: withAlpha(color.rose, 0.1),
    borderRadius: 12,
    padding: 12,
    lineHeight: 19,
  },
  helper: { ...type.caption, color: color.textDim, lineHeight: 19 },
  });
}
