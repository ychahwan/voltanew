import { memo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { ChoiceChip } from "@/ui/ChoiceChip";
import { space, type, useUiTheme } from "@/ui/theme";

export interface FilterPerson {
  _id: string;
  name: string;
}

interface Props {
  people: FilterPerson[];
  value: string;
  onChange: (next: string) => void;
}

/**
 * Assignee chips, full-bleed: the negative margin cancels the screen padding
 * so the first chip is never clipped at the left edge, and the matching
 * content padding lets the last one scroll clear of the right edge.
 */
export const TaskFilters = memo(function TaskFilters({ people, value, onChange }: Props) {
  const { color } = useUiTheme();
  return (
    <View style={styles.wrap}>
      <Text accessibilityRole="header" style={[styles.label, { color: color.textDim }]}>
        Assigned to
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        accessibilityLabel="Filter tasks by assignee"
        accessibilityHint="Swipe horizontally to see more assignees"
      >
        <ChoiceChip label="Everyone" selected={value === "all"} onPress={() => onChange("all")} />
        <ChoiceChip
          label="Unassigned"
          selected={value === "unassigned"}
          onPress={() => onChange("unassigned")}
        />
        {people.map((person) => (
          <ChoiceChip
            key={person._id}
            label={person.name}
            selected={value === person._id}
            onPress={() => onChange(person._id)}
          />
        ))}
      </ScrollView>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { marginHorizontal: -space.lg, gap: space.xs },
  label: { ...type.caption, paddingHorizontal: space.lg },
  content: {
    flexDirection: "row",
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
});
