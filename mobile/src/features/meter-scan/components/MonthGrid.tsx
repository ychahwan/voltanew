import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { monthLabel } from "@/lib/money";
import { useUiTheme, space, withAlpha } from "@/ui/theme";

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const ROWS = [MONTHS.slice(0, 4), MONTHS.slice(4, 8), MONTHS.slice(8, 12)];

const MonthCell = memo(function MonthCell({
  value,
  year,
  selected,
  onSelect,
}: {
  value: number;
  year: number;
  selected: boolean;
  onSelect: (month: number) => void;
}) {
  const { color } = useUiTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={monthLabel(year, value)}
      onPress={() => {
        if (selected) return;
        void Haptics.selectionAsync().catch(() => {});
        onSelect(value);
      }}
      style={[
        styles.cell,
        {
          backgroundColor: selected ? withAlpha(color.accent, 0.16) : color.inputBg,
          borderColor: selected ? withAlpha(color.accent, 0.5) : color.border,
        },
      ]}
    >
      <Text
        style={[styles.cellText, { color: selected ? color.accent : color.textDim }]}
        numberOfLines={1}
      >
        {monthLabel(year, value).split(" ")[0]}
      </Text>
    </Pressable>
  );
});

/** 4 x 3 grid — equal cells, no wrapping chips, no uneven rows. */
export function MonthGrid({
  value,
  year,
  onChange,
}: {
  value: number;
  year: number;
  onChange: (month: number) => void;
}) {
  return (
    <View style={styles.grid}>
      {ROWS.map((row) => (
        <View key={row[0]} style={styles.row}>
          {row.map((month) => (
            <MonthCell
              key={month}
              value={month}
              year={year}
              selected={value === month}
              onSelect={onChange}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: space.sm },
  row: { flexDirection: "row", gap: space.sm },
  cell: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  cellText: { fontSize: 14, fontWeight: "600" },
});
