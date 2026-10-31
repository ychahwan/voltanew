import { useMemo, useState } from "react";
import {
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useAuthToken } from "@convex-dev/auth/react";
import * as ImagePicker from "expo-image-picker";
import {
  Button,
  Card,
  Chip,
  Empty,
  ErrorText,
  Loading,
  priorityTone,
  statusTone,
  ScreenHeader,
  TextField,
} from "@/components/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { friendlyError } from "@/lib/errors";
import { api, type Id } from "@/lib/api";
import { typeScale, radius } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { timeAgo } from "@/lib/money";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { prepareMeterImage, uploadTaskImage, type PreparedImage } from "@/lib/upload";

type TaskStatus = "todo" | "in_progress" | "done";
type Filter = "open" | "done";
type Priority = "low" | "medium" | "high" | "urgent";

/**
 * Row shape of the paginated task feed (server injects display names + image URL).
 */
type TaskRow = import("convex/server").FunctionReturnType<typeof api.tasks.listPage>["page"][number];

const PRIORITIES: Priority[] = ["low", "medium", "high", "urgent"];

/**
 * Task queue. The server pages admin tenant feeds and the caller's assigned /
 * created feeds separately, enforcing the role and tenant scope.
 */
export default function Tasks() {
  const insets = useSafeAreaInsets();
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
  const visible = useMemo(() => {
    return taskRows
      .filter((task) => filter === "open" ? task.status !== "done" : task.status === "done")
      .filter((task) => assigneeFilter === "all" || (assigneeFilter === "unassigned" ? !task.assigneeId : task.assigneeId === assigneeFilter));
  }, [taskRows, filter, assigneeFilter]);

  if (tasksLoading) return <Loading label="Loading tasks…" />;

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
        contentContainerStyle={{ padding: 16, paddingTop: 16 + insets.top, gap: 10, paddingBottom: 120 }}
        ListHeaderComponent={<>
          <ScreenHeader title="Tasks" right={<View style={s.filters}><FilterBtn label="Open" active={filter === "open"} onPress={() => setFilter("open")} /><FilterBtn label="Done" active={filter === "done"} onPress={() => setFilter("done")} /></View>} />
          {isAdmin && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.assigneeFilters}>
            <FilterBtn label="Everyone" active={assigneeFilter === "all"} onPress={() => setAssigneeFilter("all")} />
            <FilterBtn label="Unassigned" active={assigneeFilter === "unassigned"} onPress={() => setAssigneeFilter("unassigned")} />
            {filterRoster.map((person) => <FilterBtn key={person._id} label={person.name} active={assigneeFilter === person._id} onPress={() => setAssigneeFilter(person._id)} />)}
          </ScrollView>}
        </>}
        ListEmptyComponent={
          <Empty text={filter === "open" ? "No open tasks. 🎉" : "Nothing completed yet."} />
        }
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
          <Card>
            {task.imageUrl ? (
              <Image
                source={{ uri: task.imageUrl }}
                style={[s.thumb, { backgroundColor: t.surfaceAlt }]}
                resizeMode="cover"
              />
            ) : null}
            {task.completionPhotoUrls.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.completionPhotos}>
                {task.completionPhotoUrls.map((url, index) => (
                  <Image key={`${task._id}-completion-${index}`} source={{ uri: url }} style={s.completionThumb} resizeMode="cover" />
                ))}
              </ScrollView>
            ) : null}
            <View style={s.cardTop}>
              <Text style={[s.taskTitle, { color: t.text }]}>{task.title}</Text>
              <Chip label={task.priority} tone={priorityTone(task.priority)} />
            </View>
            {task.description ? (
              <Text style={[s.desc, { color: t.textMuted }]}>{task.description}</Text>
            ) : null}
            <View style={s.metaRow}>
              {task.status !== "done" ? (
                <Chip label={task.status === "todo" ? "To do" : "In progress"} tone={statusTone(task.status)} />
              ) : (
                <Chip label="Done" tone="success" />
              )}
              {task.dueDate ? <Text style={[s.due, { color: t.warning }]}>Due {task.dueDate}</Text> : null}
              <Text style={[s.ago, { color: t.textMuted }]}>{timeAgo(task.createdAt)}</Text>
            </View>
            <View style={s.metaRow}>
              <Text style={[s.byline, { color: t.textMuted }]}>
                from {task.creatorName}
                {task.assigneeName ? ` · for ${task.assigneeName}` : ""}
              </Text>
            </View>
            {error?.id === task._id ? <ErrorText>{error.message}</ErrorText> : null}
            {task.status !== "done" || canEdit(task) ? (
              <View style={s.actions}>
                {task.status === "todo" ? (
                  <Button
                    title="Start"
                    variant="outline"
                    small
                    loading={busyId === task._id}
                    onPress={() => void move(task._id, "in_progress")}
                  />
                ) : null}
                {task.status !== "done" ? (
                  <Button
                    title="Mark done"
                    small
                    loading={busyId === task._id}
                    onPress={() => setCompletionTask(task)}
                  />
                ) : null}
                {canEdit(task) ? (
                  <Button
                    title="Edit"
                    variant="ghost"
                    small
                    icon="create-outline"                  onPress={() => {
                    setError(null);
                    setEditTask(task);
                  }}
                  />
                ) : null}
              </View>
            ) : null}
          </Card>
        )}
      />

      {editTask ? (
        <EditTaskModal task={editTask} onClose={() => setEditTask(null)} />
      ) : null}
      {completionTask ? (
        <CompleteTaskModal task={completionTask} onClose={() => setCompletionTask(null)} />
      ) : null}
    </View>
  );
}

function CompleteTaskModal({ task, onClose }: { task: TaskRow; onClose: () => void }) {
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

function FilterBtn({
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
        s.filterBtn,
        { color: t.textMuted, borderColor: t.border },
        active && { color: t.primary, borderColor: t.primary },
      ]}
    >
      {label}
    </Text>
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
  filters: { flexDirection: "row", gap: 8 },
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
