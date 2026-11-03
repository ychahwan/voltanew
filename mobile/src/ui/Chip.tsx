import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { surface, withAlpha } from "./theme";

interface Props {
  label: string;
  tone: string;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  /** Text case: tags read "High", statuses read "In progress". */
  capitalize?: boolean;
}

/** Small tinted label — colour is always paired with the text itself. */
export function Chip({ label, tone, icon, capitalize }: Props) {
  return (
    <View style={[styles.chip, { backgroundColor: withAlpha(tone, 0.15) }]}>
      {icon ? <Ionicons name={icon} size={11} color={tone} /> : null}
      <Text
        numberOfLines={1}
        style={[
          styles.text,
          { color: tone },
          capitalize && styles.capitalize,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: surface.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    flexShrink: 1,
  },
  text: { fontSize: 12, fontWeight: "700" },
  capitalize: { textTransform: "capitalize" },
});
