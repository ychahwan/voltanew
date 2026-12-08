import { useMemo, useState } from "react";
import {
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useConvex, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useAuthToken } from "@convex-dev/auth/react";
import * as ImagePicker from "expo-image-picker";
import { Button, ErrorText, TextField } from "@/components/ui";
import { QueryBoundary } from "@/components/QueryBoundary";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { friendlyError } from "@/lib/errors";
import { api, type Id } from "@/lib/api";
import { typeScale, radius } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { prepareMeterImage, uploadTaskImage, type PreparedImage } from "@/lib/upload";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { Segmented } from "@/ui/Segmented";
import { space } from "@/ui/theme";
import { TaskCard } from "@/features/tasks/components/TaskCard";
import { parseLocalDay, type TaskRow } from "@/features/tasks/taskDates";
import { TaskFilters } from "@/features/tasks/components/TaskFilters";
import { TasksEmpty } from "@/features/tasks/components/TasksEmpty";
import { TasksSkeleton } from "@/features/tasks/components/TasksSkeleton";

type TaskStatus = "todo" | "in_progress" | "done";
type Filter = "open" | "done";
type Priority = "low" | "medium" | "high" | "urgent";

const PRIORITIES: Priority[] = ["low", "medium", "high", "urgent"];

const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

/**
 * Task queue. The server pages admin tenant feeds and the caller's assigned /
 * created feeds separately, enforcing the role and tenant scope.
 */
export default function TasksRoute() {
  // A regressed task query must not blank the whole app.
  return (
    <QueryBoundary>
      <Tasks />
    </QueryBoundary>
  );
}

function Tasks() {
  const insets = useSafeAreaInsets();
  const client = useConvex();
  const { t } = useTheme();
  const { user } = useCurrentUser();
  const isAdmin = user?.role === "tenant_admin" || user?.role === "platform_admin";
  const tenantTaskPage = usePaginatedQuery(
    api.tasks.listPage,
    isAdmin ? { kind: "tenant" } : "skip",
    { initialNumItems: 50 },
  );
  const assignedTaskPage = usePaginatedQuery(
    api.tasks.listPage,
    isAdmin ? "skip" : { kind: "assigned" },
    { initialNumItems: 25 },
  );
  const createdTaskPage = usePaginatedQuery(
    api.tasks.listPage,
    isAdmin ? "skip" : { kind: "created" },
    { initialNumItems: 25 },
  );
  const staff = useQuery(api.tasks.staffDirectory, {});
  const setStatus = useMutation(api.tasks.updateStatus);

  const [filter, setFilter] = useState<Filter>("open");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Optimistic removal: the card leaves the list the moment the completion
  // mutation resolves, before the realtime page re-renders.
  const [recentlyDone, setRecentlyDone] = useState<readonly string[]>([]);
  const [editTask, setEditTask] = useState<TaskRow | null>(null);
  const [completionTask, setCompletionTask] = useState<TaskRow | null>(null);

  // Server rule (tasks.updateDetails): only the creator or an admin can edit
  // details; anyone involved may move status.
  const canEdit = (task: TaskRow) => isAdmin || task.creatorId === user?._id;

  // Filter roster (admin only): tenant admins + operators + collectors —
  // the four roles that appear in the assignee filter. staffDirectory only
  // carries assignable staff (operators/collectors, feeding the assignment
  // picker), so the tenant admin is joined here from the signed-in user,
  // deduped by id. Customers/platform admins never route here.
  const filterRoster = useMemo(() => {
    const roster = [...(staff ?? [])];
    if (user?.role === "tenant_admin" && !roster.some((p) => p._id === user._id)) {
      roster.unshift({
        _id: user._id,
        name: user.name || user.phone || "Tenant admin",
        phone: user.phone,
        role: user.role,
      });
    }
    return roster;
  }, [staff, user]);

  const tasksLoading = isAdmin
    ? tenantTaskPage.status === "LoadingFirstPage"
    : assignedTaskPage.status === "LoadingFirstPage" || createdTaskPage.status === "LoadingFirstPage";
  const taskRows = useMemo(() => {
    const rows = isAdmin
      ? tenantTaskPage.results
      : [...assignedTaskPage.results, ...createdTaskPage.results];
    return [...new Map(rows.map((task) => [task._id, task])).values()]
      .sort((left, right) => right.createdAt - left.createdAt);
  }, [isAdmin, tenantTaskPage.results, assignedTaskPage.results, createdTaskPage.results]);
  // Assignee filter first: the segmented counts describe THAT subset.
  const byAssignee = useMemo(
    () =>
      taskRows
        .filter((task) => !recentlyDone.includes(task._id))
        .filter((task) =>
          assigneeFilter === "all"
            ? true
            : assigneeFilter === "unassigned"
              ? !task.assigneeId
              : task.assigneeId === assigneeFilter,
        ),
    [taskRows, assigneeFilter, recentlyDone],
  );

  const counts = useMemo(() => {
    const open = byAssignee.filter((task) => task.status !== "done");
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const overdue = open.filter((task) => {
      const due = task.dueDate ? parseLocalDay(task.dueDate) : null;
      return due !== null && due.getTime() < startOfToday;
    }).length;
    return { open: open.length, done: byAssignee.length - open.length, overdue };
  }, [byAssignee]);

  const visible = useMemo(() => {
    const rows = byAssignee.filter((task) =>
      filter === "open" ? task.status !== "done" : task.status === "done",
    );
    if (filter === "done") {
      return rows.sort(
        (a, b) =>
          (b.completedAt ?? b.updatedAt ?? b.createdAt) -
          (a.completedAt ?? a.updatedAt ?? a.createdAt),
      );
    }
    // Open: overdue first, then soonest due, then highest priority.
    const dueValue = (task: TaskRow) =>
      task.dueDate ? (parseLocalDay(task.dueDate)?.getTime() ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
    return rows.sort(
      (a, b) =>
        dueValue(a) - dueValue(b) ||
        (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9),
    );
  }, [byAssignee, filter]);

  const headerCaption = counts.overdue > 0
    ? `${counts.open} open · ${counts.overdue} overdue`
    : `${counts.open} open`;

  const refresh = async () => {
    setRefreshing(true);
    setRefreshError(false);
    try {
      await client.query(api.tasks.dashboardSummary, {});
    } catch {
      setRefreshError(true);
    } finally {
      setRefreshing(false);
    }
  };

  const moveTo = async (task: TaskRow, status: TaskStatus) => {
    await move(task._id, status);
  };

  if (tasksLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
        <TasksSkeleton />
      </View>
    );
  }

  const tasksLoadingMore = isAdmin
    ? tenantTaskPage.status === "LoadingMore"
    : assignedTaskPage.status === "LoadingMore" || createdTaskPage.status === "LoadingMore";
  const tasksCanLoadMore = isAdmin
    ? tenantTaskPage.status === "CanLoadMore"
    : assignedTaskPage.status === "CanLoadMore" || createdTaskPage.status === "CanLoadMore";
  const loadMoreTasks = () => {
    if (isAdmin) {
      if (tenantTaskPage.status === "CanLoadMore") tenantTaskPage.loadMore(50);
      return;
    }
    if (assignedTaskPage.status === "CanLoadMore") assignedTaskPage.loadMore(25);
    if (createdTaskPage.status === "CanLoadMore") createdTaskPage.loadMore(25);
  };

  const move = async (id: Id<"tasks">, status: TaskStatus) => {
    setBusyId(id);
    setError(null);
    try {
      await setStatus({ id, status });
    } catch (err) {
      // Tie the message to the row so it stays visible AFTER the busy
      // spinner clears — a transient `busyId === id` gate would hide it.
      setError({ id, message: friendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <FlatList
        data={visible}
        keyExtractor={(task) => task._id}
        contentContainerStyle={{ padding: space.lg, paddingTop: space.lg + insets.top, gap: space.md, paddingBottom: 120 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.primary} colors={[t.primary]} />
        }
        ListHeaderComponent={<View style={{ gap: space.lg, marginBottom: space.xs }}>
          <ScreenHeader title="Tasks" caption={headerCaption} />
          <Segmented
            options={[
              { key: "open" as Filter, label: `Open · ${counts.open}` },
              { key: "done" as Filter, label: `Done · ${counts.done}` },
            ]}
            value={filter}
            onChange={setFilter}
            accessibilityLabel="Task status"
          />
          {isAdmin ? (
            <TaskFilters people={filterRoster} value={assigneeFilter} onChange={setAssigneeFilter} />
          ) : null}
          {refreshError ? (
            <Pressable
              onPress={() => void refresh()}
              accessibilityRole="button"
              accessibilityLabel="Could not refresh. Tap to retry."
              style={[s.banner, { backgroundColor: t.dangerSoft, borderColor: t.danger }]}
            >
              <Text style={[s.bannerText, { color: t.danger }]}>Couldn&apos;t refresh. Tap to retry.</Text>
            </Pressable>
          ) : null}
        </View>}
        ListEmptyComponent={<TasksEmpty mode={filter} />}
        ListFooterComponent={tasksCanLoadMore || tasksLoadingMore ? (
          <View style={s.footer}>
            <Text style={[s.footerText, { color: t.textMuted }]}>Showing loaded tasks; older tasks may be available.</Text>
            <Button
              title={tasksLoadingMore ? "Loading…" : "Load more tasks"}
              variant="outline"
              loading={tasksLoadingMore}
              disabled={tasksLoadingMore}
              onPress={loadMoreTasks}
            />
          </View>
        ) : null}
        renderItem={({ item: task }) => (
          <TaskCard
            task={task}
            busy={busyId === task._id}
            errorText={error?.id === task._id ? error.message : undefined}
            canEdit={canEdit(task)}
            onStart={() => void moveTo(task, "in_progress")}
            onReopen={() => void moveTo(task, "todo")}
            onMarkDone={() => setCompletionTask(task)}
            onEdit={() => {
              setError(null);
              setEditTask(task);
            }}
          />
        )}
      />

      {editTask ? (
        <EditTaskModal task={editTask} onClose={() => setEditTask(null)} />
      ) : null}
      {completionTask ? (
        <CompleteTaskModal
          task={completionTask}
          onClose={() => setCompletionTask(null)}
          onCompleted={() =>
            setRecentlyDone((current) =>
              current.includes(completionTask._id) ? current : [...current, completionTask._id],
            )
          }
        />
      ) : null}
    </View>
  );
}

function CompleteTaskModal({
  task,
  onClose,
  onCompleted,
}: {
  task: TaskRow;
  onClose: () => void;
  onCompleted?: () => void;
}) {
  const accessToken = useAuthToken();
  const { t } = useTheme();
  const setStatus = useMutation(api.tasks.updateStatus);
  const abandonUpload = useMutation(api.storageUploads.abandon);
  const [photos, setPhotos] = useState<PreparedImage[]>([]);
  const [uploadedByUri, setUploadedByUri] = useState<Record<string, Awaited<ReturnType<typeof uploadTaskImage>>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    for (const upload of Object.values(uploadedByUri)) {
      void abandonUpload({ intentId: upload.uploadIntentId, storageId: upload.storageId }).catch(() => {});
    }
    onClose();
  };

  const pickPhoto = async (camera: boolean) => {
    if (busy || photos.length >= 5) return;
    setError(null);
    try {
      const result = camera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8, exif: false })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8, exif: false });
      if (!result.canceled && result.assets[0]) {
        const prepared = await prepareMeterImage(result.assets[0].uri);
        setPhotos((current) => current.some((photo) => photo.uri === prepared.uri)
          ? current
          : [...current, prepared].slice(0, 5));
      }
    } catch (err) {
      setError(friendlyError(err));
    }
  };

  const complete = async () => {
    if (busy) return;
    if (photos.length === 0) {
      setError("Add at least one photo before completing this task.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const completionImages: Awaited<ReturnType<typeof uploadTaskImage>>[] = [];
      for (const photo of photos) {
        let uploaded = uploadedByUri[photo.uri];
        if (!uploaded) {
          uploaded = await uploadTaskImage(
            photo.uri,
            photo.mimeType,
            accessToken,
            task._id,
          );
          setUploadedByUri((current) => ({ ...current, [photo.uri]: uploaded }));
        }
        completionImages.push(uploaded);
      }
      await setStatus({
        id: task._id,
        status: "done",
        completionImages,
      });
      onCompleted?.();
      close();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={busy ? undefined : close}>
      <View style={[s.modalBackdrop, { backgroundColor: t.modalBackdrop }]}>
        <View style={[s.modalSheet, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Text style={[s.modalTitle, { color: t.text }]}>Complete task</Text>
          <Text style={[s.completionHint, { color: t.textMuted }]}>
            Add at least one photo of the completed work. Cancel this prompt to leave the task open.
          </Text>
          {photos.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.completionPhotos}>
              {photos.map((photo, index) => (
                <Pressable
                  key={`${photo.uri}-${index}`}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove photo ${index + 1}`}
                  onPress={() => {
                    const upload = uploadedByUri[photo.uri];
                    if (upload) {
                      void abandonUpload({
                        intentId: upload.uploadIntentId,
                        storageId: upload.storageId,
                      }).catch(() => {});
                    }
                    setPhotos((current) => current.filter((_, photoIndex) => photoIndex !== index));
                    setUploadedByUri((current) => {
                      const next = { ...current };
                      delete next[photo.uri];
                      return next;
                    });
                  }}
                >
                  <Image source={{ uri: photo.uri }} style={s.completionThumb} resizeMode="cover" />
                  <Text style={[s.photoRemove, { color: t.textMuted }]}>Remove</Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          <View style={s.chipRow}>
            <Button title="Take photo" variant="outline" small icon="camera-outline" disabled={busy || photos.length >= 5} onPress={() => void pickPhoto(true)} />
            <Button title="Library" variant="outline" small icon="images-outline" disabled={busy || photos.length >= 5} onPress={() => void pickPhoto(false)} />
          </View>
          {error ? <ErrorText>{error}</ErrorText> : null}
          {photos.length > 0 ? (
            <Button title={`Done with ${photos.length} photo${photos.length === 1 ? "" : "s"}`} loading={busy} onPress={() => void complete()} />
          ) : null}
          <View style={s.completionActions}>
            <Button title="Cancel" variant="outline" disabled={busy} onPress={close} style={{ flex: 1 }} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Edit sheet for one task. Mirrors the web app's edit dialog fields; the
 * photo is downscaled + uploaded exactly like meter scans (lib/upload.ts).
 */
function EditTaskModal({
  task,
  onClose,
}: {
  task: TaskRow;
  onClose: () => void;
}) {
  const accessToken = useAuthToken();
  const { t } = useTheme();
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [assigneeId, setAssigneeId] = useState<Id<"users"> | "">(
    task.assigneeId ?? "",
  );
  const [dueDate, setDueDate] = useState(task.dueDate ?? "");
  const [newImage, setNewImage] = useState<PreparedImage | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const staff = useQuery(api.tasks.staffDirectory, {});
  const updateDetails = useMutation(api.tasks.updateDetails);
  const abandonUpload = useMutation(api.storageUploads.abandon);

  const existingImageUri = removeImage || newImage ? null : task.imageUrl;
  const canSubmit = title.trim().length > 0 && !busy;

  const pickImage = async (fromCamera: boolean) => {
    setError(null);
    try {
      const res = fromCamera
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ["images"],
            quality: 0.8,
            exif: false, // strip GPS metadata — privacy on shared devices
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ["images"],
            quality: 0.8,
            exif: false,
          });
      if (!res.canceled && res.assets[0]) {
        const prepared = await prepareMeterImage(res.assets[0].uri);
        setNewImage(prepared);
        setRemoveImage(false);
      }
    } catch (err) {
      setError(friendlyError(err));
    }
  };

  const save = async () => {
    if (!canSubmit) return;
    const trimmedDue = dueDate.trim();
    if (trimmedDue && !/^\d{4}-\d{2}-\d{2}$/.test(trimmedDue)) {
      setError("Due date must be YYYY-MM-DD (e.g. 2026-10-15).");
      return;
    }
    setBusy(true);
    setError(null);
    let uploadedImage: Awaited<ReturnType<typeof uploadTaskImage>> | undefined;
    try {
      // A newly picked photo is uploaded first, then attached by storage id.
      if (newImage) {
        uploadedImage = await uploadTaskImage(
          newImage.uri,
          newImage.mimeType,
          accessToken,
          task._id,
        );
      }
      await updateDetails({
        id: task._id,
        title: title.trim(),
        // "" clears the description / due date; only assigning a real staff
        // id changes the assignee (clearAssignee removes it entirely).
        description,
        priority,
        assigneeId: assigneeId || undefined,
        clearAssignee: task.assigneeId && !assigneeId ? true : undefined,
        dueDate: trimmedDue,
        ...(uploadedImage
          ? {
              imageStorageId: uploadedImage.storageId,
              imageUploadIntentId: uploadedImage.uploadIntentId,
            }
          : {}),
        ...(!newImage && removeImage ? { removeImage: true } : {}),
      });
      onClose();
    } catch (err) {
      if (uploadedImage) {
        try {
          await abandonUpload({
            intentId: uploadedImage.uploadIntentId,
            storageId: uploadedImage.storageId,
          });
        } catch {
          // Preserve the update error; consumed or referenced files cannot be deleted.
        }
      }
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[s.modalBackdrop, { backgroundColor: t.modalBackdrop }]}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable style={s.modalBackdropHit} onPress={onClose}>
          <Pressable style={[s.modalSheet, { backgroundColor: t.surface, borderColor: t.border }]} onPress={() => {}}>
            <ScrollView keyboardShouldPersistTaps="handled" style={s.sheetScroll}>
              <Text style={[s.modalTitle, { color: t.text }]}>Edit task</Text>
              <TextField
                label="Title"
                value={title}
                onChangeText={setTitle}
                placeholder="What needs to happen?"
                maxLength={120}
              />
              <TextField
                label="Notes"
                value={description}
                onChangeText={setDescription}
                placeholder="Details, location, cabinet…"
                multiline
                style={s.notesField}
              />
              <Text style={[s.fieldLabel, { color: t.textMuted }]}>Priority</Text>
              <View style={s.chipRow}>
                {PRIORITIES.map((p) => (
                  <PickChip
                    key={p}
                    label={p}
                    active={priority === p}
                    onPress={() => setPriority(p)}
                  />
                ))}
              </View>
              {staff === undefined ? null : (
                <>
                  <Text style={[s.fieldLabel, { color: t.textMuted }]}>Assignee</Text>
                  <View style={s.chipRow}>
                    <PickChip
                      label="Unassigned"
                      active={!assigneeId}
                      onPress={() => setAssigneeId("")}
                    />
                    {(staff ?? []).map((u) => (
                      <PickChip
                        key={u._id}
                        label={u.name}
                        active={assigneeId === u._id}
                        onPress={() => setAssigneeId(u._id)}
                      />
                    ))}
                  </View>
                </>
              )}
              <TextField
                label="Due date"
                value={dueDate}
                onChangeText={setDueDate}
                placeholder="YYYY-MM-DD (optional)"
                maxLength={10}
                autoCapitalize="none"
              />
              <Text style={[s.fieldLabel, { color: t.textMuted }]}>Photo</Text>
              {newImage || existingImageUri ? (
                <View style={{ gap: 8 }}>
                  <Image
                    source={{ uri: newImage ? newImage.uri : (existingImageUri as string) }}
                    style={[s.sheetPreview, { backgroundColor: t.surfaceAlt }]}
                    resizeMode="cover"
                  />
                  <Button
                    title={newImage ? "Undo new photo" : "Remove photo"}
                    variant="ghost"
                    small
                    icon={newImage ? "refresh-outline" : "trash-outline"}
                    onPress={() => {
                      if (newImage) setNewImage(null);
                      else setRemoveImage(true);
                    }}
                  />
                </View>
              ) : null}
              <View style={s.chipRow}>
                <Button
                  title="Camera"
                  variant="outline"
                  small
                  icon="camera-outline"
                  onPress={() => void pickImage(true)}
                />
                <Button
                  title="Library"
                  variant="outline"
                  small
                  icon="images-outline"
                  onPress={() => void pickImage(false)}
                />
              </View>
              {error ? <ErrorText>{error}</ErrorText> : null}
              <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
                <Button title="Cancel" variant="outline" onPress={onClose} style={{ flex: 1 }} />
                <Button
                  title={busy ? "Uploading…" : "Save"}
                  onPress={() => void save()}
                  loading={busy}
                  disabled={!canSubmit}
                  style={{ flex: 1 }}
                />
              </View>
              <View style={{ height: 8 }} />
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Selectable pill used for priority + assignee in the edit sheet. */
function PickChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const { t } = useTheme();
  return (
    <Text
      onPress={onPress}
      style={[
        s.pickChip,
        { color: t.textMuted, borderColor: t.border },
        active && { color: t.onPrimary, backgroundColor: t.primary, borderColor: t.primary },
      ]}
      numberOfLines={1}
    >
      {label}
    </Text>
  );
}

const s = StyleSheet.create({
  banner: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: 44,
    justifyContent: "center",
  },
  bannerText: { fontSize: 13 },
  footer: { gap: 8, paddingTop: 6, paddingBottom: 16 },
  footerText: { fontSize: typeScale.xs, textAlign: "center" },
  assigneeFilters: { gap: 8, paddingBottom: 14, paddingRight: 16 },
  filterBtn: {
    fontSize: typeScale.sm,
    fontWeight: "700",
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 5,
    overflow: "hidden",
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", gap: 10, alignItems: "flex-start" },
  taskTitle: { fontSize: typeScale.lg, fontWeight: "700", flexShrink: 1 },
  desc: { fontSize: typeScale.sm, lineHeight: 19 },
  thumb: {
    width: "100%",
    height: 150,
    borderRadius: radius.md,
    marginBottom: 10,
  },
  completionPhotos: { gap: 8, paddingVertical: 8 },
  completionThumb: { width: 96, height: 96, borderRadius: radius.md },
  completionHint: { fontSize: typeScale.sm, lineHeight: 20, marginBottom: 14 },
  completionActions: { flexDirection: "row", gap: 10, marginTop: 10 },
  photoRemove: { fontSize: typeScale.xs, textAlign: "center", marginTop: 3 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  due: { fontSize: typeScale.xs, fontWeight: "700" },
  ago: { fontSize: typeScale.xs },
  byline: { fontSize: typeScale.xs },
  actions: { flexDirection: "row", gap: 10, marginTop: 4, justifyContent: "flex-end", flexWrap: "wrap" },
  modalBackdrop: {
    flex: 1,
    justifyContent: "center",
    padding: 18,
  },
  modalBackdropHit: { flex: 1, justifyContent: "center" },
  modalSheet: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 18,
    maxHeight: "88%",
  },
  sheetScroll: { flexGrow: 0 },
  modalTitle: { fontSize: typeScale.lg, fontWeight: "800", marginBottom: 10 },
  fieldLabel: {
    fontSize: typeScale.xs,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 6,
    marginTop: 4,
  },
  notesField: { minHeight: 70 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  pickChip: {
    fontSize: typeScale.sm,
    fontWeight: "700",
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
    overflow: "hidden",
    maxWidth: 160,
  },
  sheetPreview: {
    width: "100%",
    height: 160,
    borderRadius: radius.md,
  },
});
