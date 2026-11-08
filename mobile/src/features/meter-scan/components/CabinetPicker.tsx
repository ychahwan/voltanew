import { useState } from "react";
import {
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
import { api, type Id } from "@/lib/api";
import { useUiTheme, space, surface, type, type UiColors } from "@/ui/theme";

interface Props {
  visible: boolean;
  selectedId: Id<"cabinets"> | null;
  onSelect: (id: Id<"cabinets">) => void;
  onClose: () => void;
}

/** Search-as-you-type cabinet picker (bounded server query, never a raw list). */
export function CabinetPicker({
  visible,
  selectedId,
  onSelect,
  onClose,
}: Props) {
  const { color, styles } = useUiTheme(createStyles);
  const [query, setQuery] = useState("");
  const matches = useQuery(api.cabinets.searchOptions, {
    kind: "electricity",
    q: query,
    selectedId: selectedId ?? undefined,
  });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.title}>Select cabinet</Text>
          <View style={styles.searchWrap}>
            <Ionicons name="search" size={17} color={color.textDim} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search name or code…"
              placeholderTextColor={color.textDim}
              style={styles.input}
              autoFocus
              autoCorrect={false}
              autoCapitalize="none"
            />
            {query ? (
              <Pressable
                onPress={() => setQuery("")}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Text style={styles.clear}>Clear</Text>
              </Pressable>
            ) : null}
          </View>
          <ScrollView
            style={{ maxHeight: 380 }}
            keyboardShouldPersistTaps="handled"
          >
            {(matches ?? []).length === 0 ? (
              <Text style={styles.empty}>No cabinets match “{query}”.</Text>
            ) : (
              (matches ?? []).map((cabinet) => (
                <Pressable
                  key={cabinet._id}
                  accessibilityRole="button"
                  accessibilityLabel={`${cabinet.code} ${cabinet.name}`}
                  style={styles.row}
                  onPress={() => {
                    onSelect(cabinet._id);
                    setQuery("");
                  }}
                >
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {cabinet.code} · {cabinet.name}
                    </Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {[cabinet.zone, cabinet.location]
                        .filter(Boolean)
                        .join(" — ") || "No location"}
                    </Text>
                  </View>
                  {selectedId === cabinet._id ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color={color.accent}
                    />
                  ) : null}
                </Pressable>
              ))
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      justifyContent: "center",
      padding: space.xl,
      backgroundColor: color.modalBackdrop,
    },
    sheet: {
      borderRadius: surface.card,
      borderWidth: 1,
      borderColor: color.border,
      backgroundColor: color.card,
      padding: space.lg,
      gap: space.md,
    },
    title: { ...type.cardTitle, color: color.text },
    searchWrap: {
      flexDirection: "row",
      alignItems: "center",
      gap: space.sm,
      height: 48,
      borderRadius: surface.field,
      borderWidth: 1,
      borderColor: color.border,
      backgroundColor: color.inputBg,
      paddingHorizontal: space.md,
    },
    input: {
      flex: 1,
      minWidth: 0,
      ...type.body,
      color: color.text,
      paddingVertical: 0,
    },
    clear: { ...type.caption, fontWeight: "700", color: color.accent },
    empty: {
      ...type.body,
      color: color.textDim,
      paddingVertical: 18,
      textAlign: "center",
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: space.sm,
      paddingVertical: 12,
      minHeight: 52,
    },
    rowText: { flex: 1, minWidth: 0, gap: 1 },
    rowTitle: { ...type.label, fontWeight: "700", color: color.text },
    rowSub: { ...type.caption, color: color.textDim },
  });
}
