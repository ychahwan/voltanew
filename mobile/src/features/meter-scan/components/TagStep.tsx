import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";
import { MonthGrid } from "./MonthGrid";

interface SelectedCabinet {
  code: string;
  name: string;
}

interface Props {
  selected: SelectedCabinet | null;
  month: number;
  year: number;
  onOpenPicker: () => void;
  onClear: () => void;
  onMonthChange: (month: number) => void;
}

export function TagStep({ selected, month, year, onOpenPicker, onClear, onMonthChange }: Props) {
  const { color, styles } = useUiTheme(createStyles);
  return (
    <View style={styles.wrap}>
      <View style={styles.block}>
        {/* textDim, never a default (black) text colour on the dark card. */}
        <Text style={styles.label}>Cabinet</Text>
        <Pressable
          onPress={onOpenPicker}
          accessibilityRole="button"
          accessibilityLabel={selected ? `Cabinet ${selected.code}. Change` : "Search cabinets"}
          style={[
            styles.field,
            selected ? { borderColor: withAlpha(color.accent, 0.4) } : { borderColor: color.border },
          ]}
        >
          <Ionicons name="search" size={16} color={color.textDim} />
          <Text
            style={[styles.fieldText, selected ? styles.fieldValue : null]}
            numberOfLines={1}
          >
            {selected ? `${selected.code} · ${selected.name}` : "Search cabinets by code…"}
          </Text>
          {selected ? (
            <Ionicons name="checkmark-circle" size={18} color={color.accent} />
          ) : (
            <Ionicons name="chevron-forward" size={16} color={color.textDim} />
          )}
        </Pressable>
        {selected ? (
          <Pressable onPress={onClear} accessibilityRole="button" accessibilityLabel="Clear cabinet">
            <Text style={styles.clear}>Clear selection</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.block}>
        <Text style={styles.label}>Billing month · {year}</Text>
        <MonthGrid value={month} year={year} onChange={onMonthChange} />
      </View>
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  wrap: { gap: space.lg },
  block: { gap: space.sm },
  label: { ...type.label, fontWeight: "600", color: color.textDim },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    height: 48,
    borderRadius: surface.field,
    borderWidth: 1,
    backgroundColor: color.inputBg,
    paddingHorizontal: space.md,
  },
  fieldText: { flex: 1, minWidth: 0, ...type.body, color: color.textDim },
  fieldValue: { color: color.text, fontWeight: "600" },
  clear: { ...type.caption, fontWeight: "700", color: color.accent, paddingVertical: 4 },
  });
}
