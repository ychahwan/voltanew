# Task workflow

## Web task feed pagination

The web and mobile Tasks screens use `api.tasks.listPage` with server-enforced page sizes up to 100 (web defaults to 25 and offers 50/100; mobile uses 25 for staff and 50 for admins). Tenant/platform admins page the tenant feed by `createdAt` descending. Other staff use separate tenant-plus-assignee and tenant-plus-creator indexes; clients deduplicate and sort the loaded pages. Customer requests return an empty terminal page, and requesting the tenant-wide feed from a non-admin is denied server-side. Web title search and the shared Status, Priority, Due date, and Assignee filters run in Convex before cursor pagination. Feed selection uses tenant/scope-leading indexes; the non-search path chooses an indexed date, assignee, status, or priority range and applies remaining filters before pagination. Those filtered reads cap rows entering the query pipeline at 2,000 so Convex can split expensive pages rather than scan without a bound. Title search uses its dedicated search-index filter fields; Convex does not enforce `maximumRowsRead` for search queries. The exact visible count uses a 5,000-row candidate bound per authorized scope and returns unavailable when that bound is exceeded; staff assigned and created feeds are de-duplicated before counting. Mobile and web indicate loaded scope when more pages remain.

The task status, priority, and due-date indexes and expanded `search_title` filter fields are additive schema changes; deploy the schema before application code that uses them. No backfill is required because these indexes are derived directly from existing task rows.

The web task page remains mounted while its debounced title search refreshes cursor arguments. Loading is reported in the list grid (or accessibly while the board remains in place), preserving the search input's focus and value between requests.

The mobile home screen uses `tasks.dashboardSummary`, which reads only indexed open-status rows (maximum 1,000) and joins assignee names only for those rows. It returns compact counts/chart data without task descriptions or storage URLs. Above the limit it returns unavailable rather than scanning the entire task history or showing partial totals. Runtime tests verify tenant isolation, staff scope, exact small summaries, and overflow refusal. Exact summaries beyond 1,000 open tasks require a maintained aggregate and a reconciled backfill design.

Task and completion image URLs are resolved through `getVerifiedStorageUrl`; a unique consumed `taskImage` claim must match the task tenant. Unverifiable legacy images are withheld, and already-issued Convex URLs remain bearer capabilities.

The legacy one-shot `tasks.list` remains for older app bundles but is now bounded to 100 rows per source and fails with a paginated-feed hint on overflow. Current web/mobile clients do not use it. Previously deployed mobile clients may need an app update if they relied on more than 100 visible tasks.

Task seed actors are selected through the tenant/role index rather than scanning tenant users. The task-template directory reads at most 501 tenant-indexed rows and fails rather than returning an incomplete picker above 500 templates. Zone default-assignee lookup probes at most 501 `(tenant, zone)` assignments and fails clearly above 500. Settings assignment create/remove resolves an exact `(tenant, zone, user)` index range, probes two rows, and refuses duplicate legacy assignments. The additive index requires normal Convex deployment/backfill before the new mutation code is released.

## Mobile task completion

Task and template descriptions are capped at 500 characters in Convex, matching the existing web form. Public task creation, follow-up/template creation, template CRUD, and task-detail edits all use the shared server normalizer; direct API callers cannot bypass the UI cap.

The mobile Tasks screen reads the bounded `api.tasks.listPage` feeds and marks work done through `api.tasks.updateStatus`. The backend permits a task's assignee, creator, tenant admin, or platform admin to move its status after checking the task is in the caller's tenant. Customers cannot access staff tasks.

When a user selects **Mark done**, the mobile app offers camera capture, photo-library selection, removal of selected photos, completion with up to five photos, completion without photos, or cancellation. Cancel closes the prompt without changing task status. Skipping photos completes the task without adding photo records.

Completion photos are distinct from the task's editable reference/site photo. Each uploaded image uses a short-lived `taskImage` upload intent. Completion uploads must be bound to the same task whose status is changing; task-image intents bound to a different task are rejected before consumption. The mobile task-edit flow now supplies its target task ID when creating an image intent; unbound intents remain compatible with task creation and older generic edit uploads. `tasks.updateStatus` validates the task and each intent/storage ID, consumes the intent, inserts `taskCompletionPhotos` rows, and changes status in one Convex transaction. The existing `imageStorageId` is unchanged. The task query returns completion-photo URLs only for tasks already visible to that caller.

Task due dates are optional `YYYY-MM-DD` calendar dates. Both creation and detail updates validate the actual Gregorian date (including leap years) server-side before writing; shape-valid impossible dates are rejected.

The mobile completion prompt retains successful upload references while it stays open, so retrying after a failed/uncertain status request does not upload the same selected images again. The backend treats a repeated completion request as successful only when the task is already done and every supplied photo is already attached to that task by the same actor; it does not create duplicate rows or repeat the status notification.

The web task detail dialog shows the reference/site image and completion photos in separate sections. Completion photos come from `completionPhotoUrls`; they must not be hidden when the optional task reference image is absent.

Task notifications are created in the same mutation as task changes. Before inserting each recipient notification, the shared writer validates the stored user ID and confirms the recipient still exists as staff in the task's tenant. Notification reads and acknowledgements also require an active-tenant staff caller and matching notification tenant. Stale foreign-tenant links, deleted users, customer accounts, and mismatched-tenant notification rows are withheld, preventing corrupt legacy task references from disclosing task titles or status across the task visibility boundary.

Task deletion removes completion-photo rows and deletes their storage objects only after shared-storage reference checks. The five-photo per-task cap bounds reads and cleanup. Existing upload authorization validates stored MIME metadata and file size. A binary uploaded before a failed final mutation can remain unattached; `storageUploads.abandon` revokes only its pending intent because native Convex upload IDs are not bound verifiably to the generated URL. A discoverable, ownership-safe cleanup job is not implemented.

## Relevant files

- Mobile UI and upload: `mobile/src/app/(app)/tasks.tsx`, `mobile/src/lib/upload.ts`
- Convex policy/data: `src/convex/tasks.ts`, `src/convex/schema.ts`, `src/convex/storageUploads.ts`, `src/convex/storageReferences.ts`
- Regression coverage: `src/convex/__tests__/tasksCompletionPhotos.test.ts`, `tasksAuthorization.test.ts`, `storageReferences.test.ts`
- Registered-handler authorization coverage: `src/convex/__tests__/tasksAuthorizationRuntime.test.ts`
