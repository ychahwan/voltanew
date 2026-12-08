import { memo } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeOutDown, LinearTransition, useReducedMotion } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { timeAgo } from "@/lib/money";
import { Button } from "@/ui/Button";
import { Chip } from "@/ui/Chip";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";
import { dueLabel, type TaskRow } from "../taskDates";

function initials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => (part[0] ?? "").toUpperCase())
      .join("") || "?"
  );
}

interface Props {
  task: TaskRow;
  busy: boolean;
  errorText?: string;
  canEdit: boolean;
  onStart: () => void;
  onMarkDone: () => void;
  onEdit: () => void;
  onReopen: () => void;
}

export const TaskCard = memo(function TaskCard({
  task,
  busy,
  errorText,
  canEdit,
  onStart,
  onMarkDone,
  onEdit,
  onReopen,
}: Props) {
  const { color, styles } = useUiTheme(createStyles);
  const reduced = useReducedMotion();
  const priority = {
    urgent: { label: "Urgent", tone: color.rose },
    high: { label: "High", tone: color.amber },
    medium: { label: "Medium", tone: color.blue },
    low: { label: "Low", tone: color.textDim },
  }[task.priority] ?? { label: task.priority, tone: color.textDim };
  const status = {
    todo: { label: "To do", tone: color.textDim },
    in_progress: { label: "In progress", tone: color.blue },
    done: { label: "Done", tone: color.green },
  }[task.status] ?? { label: task.status, tone: color.textDim };
  const due = dueLabel(task, color);
  const assignee = task.assigneeName ?? "Unassigned";

  return (
    <Animated.View
      layout={reduced ? undefined : LinearTransition.duration(200)}
      exiting={reduced ? undefined : FadeOutDown.duration(180)}
      style={styles.card}
    >
      <View style={[styles.priorityBar, { backgroundColor: priority.tone }]} />

      <View style={styles.cardBody}>
        <View style={styles.headerRow}>
          <Text style={styles.title} numberOfLines={3}>
            {task.title}
          </Text>
          <Chip label={priority.label} tone={priority.tone} icon="flag" />
        </View>

        {task.description ? (
          <Text style={styles.description} numberOfLines={3}>
            {task.description}
          </Text>
        ) : null}

        {task.imageUrl ? (
          <Image
            source={{ uri: task.imageUrl }}
            style={styles.photo}
            resizeMode="cover"
            accessibilityLabel="Task photo"
          />
        ) : null}

        {task.completionPhotoUrls.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.photoStrip}
          >
            {task.completionPhotoUrls.map((url, index) => (
              <Image
                key={`${task._id}-completion-${index}`}
                source={{ uri: url }}
                style={styles.thumb}
                resizeMode="cover"
                accessibilityLabel={`Completion photo ${index + 1}`}
              />
            ))}
          </ScrollView>
        ) : null}

        <View style={styles.metaRow}>
          <Chip label={status.label} tone={status.tone} />
          {due ? <Chip label={due.text} tone={due.tone} icon={due.icon} /> : null}
          <Text style={styles.created}>{timeAgo(task.createdAt)}</Text>
        </View>

        <View style={styles.peopleRow}>
          <View style={[styles.personAvatar, { backgroundColor: withAlpha(color.accent, 0.15) }]}>
            <Text style={[styles.personInitials, { color: color.accent }]}>
              {initials(task.creatorName)}
            </Text>
          </View>
          <Text style={styles.personName} numberOfLines={1}>
            {task.creatorName}
          </Text>
          <Ionicons name="chevron-forward" size={12} color={color.textDim} />
          <View style={[styles.personAvatar, { backgroundColor: withAlpha(color.purple, 0.18) }]}>
            <Text style={[styles.personInitials, { color: color.purple }]}>
              {initials(assignee)}
            </Text>
          </View>
          <Text style={styles.personName} numberOfLines={1}>
            {assignee}
          </Text>
        </View>

        {errorText ? <Text style={styles.error}>{errorText}</Text> : null}

        <View style={styles.actions}>
          {task.status === "todo" ? (
            <Button
              title="Start"
              variant="outline"
              onPress={onStart}
              loading={busy}
              style={{ flex: 1 }}
            />
          ) : null}
          {task.status !== "done" ? (
            <Button
              title="Mark done"
              icon="checkmark"
              onPress={onMarkDone}
              loading={busy}
              style={{ flex: 1.3 }}
            />
          ) : (
            <Button
              title="Reopen"
              variant="outline"
              onPress={onReopen}
              loading={busy}
              style={{ flex: 1 }}
            />
          )}
          {task.status !== "done" && canEdit ? (
            <Button
              title="Edit task"
              variant="icon"
              icon="pencil"
              onPress={onEdit}
              accessibilityLabel="Edit task"
            />
          ) : null}
        </View>
      </View>
    </Animated.View>
  );
});

function createStyles(color: UiColors) {
  return StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    overflow: "hidden",
    flexDirection: "row",
  },
  priorityBar: { width: 4 },
  cardBody: { flex: 1, minWidth: 0, padding: space.lg, paddingLeft: space.lg + 4, gap: space.sm },
  headerRow: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  title: { ...type.cardTitle, color: color.text, flex: 1, minWidth: 0, lineHeight: 21 },
  description: { ...type.body, color: color.textDim, lineHeight: 19 },
  photo: { width: "100%", height: 140, borderRadius: 12, marginTop: space.xs },
  photoStrip: { gap: space.sm, paddingVertical: space.xs },
  thumb: { width: 84, height: 84, borderRadius: 12 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  created: { ...type.caption, color: color.textDim },
  peopleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  personAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  personInitials: { fontSize: 10, fontWeight: "800" },
  personName: { ...type.caption, color: color.textDim, flexShrink: 1, maxWidth: 100 },
  error: { ...type.caption, color: color.rose },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginTop: space.xs,
  },
  });
}
