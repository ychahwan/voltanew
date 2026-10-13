# Task workflow

## Mobile task completion

The mobile Tasks screen reads `api.tasks.list` and marks work done through `api.tasks.updateStatus`. The backend permits a task's assignee, creator, tenant admin, or platform admin to move its status after checking the task is in the caller's tenant. Customers cannot access staff tasks.

When a user selects **Mark done**, the mobile app offers camera capture, photo-library selection, removal of selected photos, completion with up to five photos, completion without photos, or cancellation. Cancel closes the prompt without changing task status. Skipping photos completes the task without adding photo records.

Completion photos are distinct from the task's editable reference/site photo. Each uploaded image uses a short-lived `taskImage` upload intent. `tasks.updateStatus` validates the task and each intent/storage ID, consumes the intent, inserts `taskCompletionPhotos` rows, and changes status in one Convex transaction. The existing `imageStorageId` is unchanged. The task query returns completion-photo URLs only for tasks already visible to that caller.

The mobile completion prompt retains successful upload references while it stays open, so retrying after a failed/uncertain status request does not upload the same selected images again. The backend treats a repeated completion request as successful only when the task is already done and every supplied photo is already attached to that task by the same actor; it does not create duplicate rows or repeat the status notification.

Task deletion removes completion-photo rows and deletes their storage objects only after shared-storage reference checks. The five-photo per-task cap bounds reads and cleanup. Existing upload authorization validates stored MIME metadata and file size. A binary uploaded before a failed final mutation can remain unattached; a discoverable cleanup job for expired, unreferenced task uploads is not implemented.

## Relevant files

- Mobile UI and upload: `mobile/src/app/(app)/tasks.tsx`, `mobile/src/lib/upload.ts`
- Convex policy/data: `src/convex/tasks.ts`, `src/convex/schema.ts`, `src/convex/storageUploads.ts`, `src/convex/storageReferences.ts`
- Regression coverage: `src/convex/__tests__/tasksCompletionPhotos.test.ts`, `tasksAuthorization.test.ts`, `storageReferences.test.ts`
