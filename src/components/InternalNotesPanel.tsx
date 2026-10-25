import { useState } from "react";
import { Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/lib/i18n";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type InternalNoteView<TId extends string = string> = {
  _id: TId;
  body: string;
  createdAt: number;
  updatedAt?: number;
  authorName: string | null;
  editorName: string | null;
};

type Props<TId extends string> = {
  notes: InternalNoteView<TId>[];
  isLoading: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
  isSaving: boolean;
  onAdd: (body: string) => Promise<boolean>;
  onUpdate: (noteId: TId, body: string) => Promise<boolean>;
  onDelete: (noteId: TId) => Promise<boolean>;
  onLoadMore: () => void;
};

export function InternalNotesPanel<TId extends string>({
  notes, isLoading, hasMore, isLoadingMore, isSaving, onAdd, onUpdate, onDelete, onLoadMore,
}: Props<TId>) {
  const { t, lang } = useLanguage();
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<TId | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<TId | null>(null);

  const submitNew = async () => {
    if (!draft.trim() || isSaving) return;
    if (await onAdd(draft)) setDraft("");
  };
  const submitEdit = async (noteId: TId) => {
    if (!editDraft.trim() || isSaving) return;
    if (await onUpdate(noteId, editDraft)) {
      setEditingId(null);
      setEditDraft("");
    }
  };
  const submitDelete = async () => {
    if (!deleteTarget || isSaving) return;
    if (await onDelete(deleteTarget)) setDeleteTarget(null);
  };

  return (
    <section className="space-y-4" aria-label={t("Internal notes")}>
      <div className="rounded-lg border bg-muted/20 p-3">
        <label htmlFor="internal-note-new" className="mb-2 block text-sm font-medium">{t("Add a note")}</label>
        <Textarea
          id="internal-note-new"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={4_000}
          rows={4}
          placeholder={t("Write an internal note…")}
          disabled={isSaving}
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{t("Visible only to authorized staff. Up to 4,000 characters.")}</p>
          <Button size="sm" onClick={() => void submitNew()} disabled={isSaving || !draft.trim()}>
            <Plus className="size-4" /> {t("Add note")}
          </Button>
        </div>
      </div>

      {isLoading ? <p role="status" className="text-sm text-muted-foreground">{t("Loading notes…")}</p> : null}
      {!isLoading && notes.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{t("No notes yet")}</p>
      ) : null}
      <div className="space-y-3">
        {notes.map((note) => (
          <article key={note._id} className="min-w-0 rounded-lg border p-3">
            {editingId === note._id ? (
              <>
                <label htmlFor={`internal-note-edit-${note._id}`} className="sr-only">{t("Edit note")}</label>
                <Textarea
                  id={`internal-note-edit-${note._id}`}
                  value={editDraft}
                  onChange={(event) => setEditDraft(event.target.value)}
                  maxLength={4_000}
                  rows={4}
                  disabled={isSaving}
                  autoFocus
                />
                <div className="mt-2 flex justify-end gap-2">
                  <Button size="sm" variant="ghost" disabled={isSaving} onClick={() => { setEditingId(null); setEditDraft(""); }}>
                    <X className="size-4" /> {t("Cancel")}
                  </Button>
                  <Button size="sm" disabled={isSaving || !editDraft.trim()} onClick={() => void submitEdit(note._id)}>
                    <Save className="size-4" /> {t("Save note")}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="whitespace-pre-wrap break-words text-sm">{note.body}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                  <p className="text-xs text-muted-foreground">
                    {t("Added by {name} · {date}", {
                      name: note.authorName ?? t("Former user"),
                      date: new Date(note.updatedAt ?? note.createdAt).toLocaleString(lang === "ar" ? "ar" : "en"),
                    })}
                    {note.updatedAt ? ` · ${t("Edited by {name}", { name: note.editorName ?? t("Former user") })}` : ""}
                  </p>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isSaving}
                      aria-label={t("Edit note")}
                      onClick={() => { setEditingId(note._id); setEditDraft(note.body); }}
                    >
                      <Pencil className="size-4" /> {t("Edit")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isSaving}
                      aria-label={t("Delete note")}
                      onClick={() => setDeleteTarget(note._id)}
                    >
                      <Trash2 className="size-4" /> {t("Delete")}
                    </Button>
                  </div>
                </div>
              </>
            )}
          </article>
        ))}
      </div>
      {hasMore ? (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" onClick={onLoadMore} disabled={isLoadingMore}>
            {isLoadingMore ? t("Loading…") : t("Load more notes")}
          </Button>
        </div>
      ) : null}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open && !isSaving) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Delete this note?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("This note will be permanently removed. Its deletion will be recorded in history.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSaving}>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={isSaving} onClick={(event) => { event.preventDefault(); void submitDelete(); }}>
              {isSaving ? t("Deleting…") : t("Delete note")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
