import { expect, it } from "vitest";
import { approveAiProposal, claimUpload, markUpload, nextPendingUpload, rejectAiProposal, removeUpload, saveAiProposals } from "../aiReading";

type Row = Record<string, unknown> & { _id: string };

function fixture(role = "field_operator", uploadTenant = "tenant-a") {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [{ _id: "client-a", tenantId: "tenant-a" }],
    switches: [{
      _id: "switch-a",
      tenantId: "tenant-a",
      cabinetId: "cabinet-a",
      clientId: "client-a",
      code: "SW-1",
      status: "active",
      billingMode: "consumption",
    }],
    uploads: [{
      _id: "upload-a",
      tenantId: uploadTenant,
      cabinetId: "cabinet-a",
      year: 2026,
      month: 3,
      uploadedBy: "user-a",
      status: "review",
      storageId: "photo-a",
      readingsCreated: 0,
      createdAt: 0,
      proposals: [{
        switchId: "switch-a",
        switchCode: "SW-1",
        meterValue: 125,
        confidence: 0.9,
        status: "pending",
      }],
    }],
    readings: [{
      _id: "reading-prior",
      switchId: "switch-a",
      tenantId: "tenant-a",
      year: 2026,
      month: 2,
      currValue: 100,
    }],
    events: [],
  };

  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    runMutation: async () => undefined,
    db: {
      normalizeId: (table: string, id: string) =>
        tables[table]?.some((row) => row._id === id) ? id : null,
      get: async (tableOrId: string, maybeId?: string) =>
        Object.values(tables)
          .flat()
          .find((row) => row._id === (maybeId ?? tableOrId)) ?? null,
      query: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const filters: Array<(row: Row) => boolean> = [];
            const q = {
              eq: (field: string, value: unknown) => {
                filters.push((row) => row[field] === value);
                return q;
              },
              lt: (field: string, value: number) => {
                filters.push((row) => typeof row[field] === "number" && row[field] < value);
                return q;
              },
            };
            select(q);
            rows = rows.filter((row) => filters.every((filter) => filter(row)));
            return cursor;
          },
          filter: (predicate: (q: unknown) => unknown) => {
            const q = {
              field: (field: string) => ({ field }),
              eq: (left: { field: string }, right: unknown) => (row: Row) => row[left.field] === right,
            };
            const test = predicate(q);
            if (typeof test === "function") rows = rows.filter(test as (row: Row) => boolean);
            return cursor;
          },
          order: (direction: "asc" | "desc") => {
            rows.sort((a, b) =>
              Number(a.year ?? 0) - Number(b.year ?? 0) ||
              Number(a.month ?? 0) - Number(b.month ?? 0),
            );
            if (direction === "desc") rows.reverse();
            return cursor;
          },
          first: async () => rows[0] ?? null,
          take: async (count: number) => rows.slice(0, count),
          collect: async () => rows,
        };
        return cursor;
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-new-${tables[table].length}`;
        tables[table].push({ ...value, _id: id });
        return id;
      },
      patch: async (
        tableOrId: string,
        idOrPatch: string | Record<string, unknown>,
        maybePatch?: Record<string, unknown>,
      ) => {
        const id = typeof idOrPatch === "string" ? idOrPatch : tableOrId;
        const patch = typeof idOrPatch === "string" ? maybePatch! : idOrPatch;
        const row = Object.values(tables).flat().find((item) => item._id === id);
        if (!row) throw new Error("not found");
        Object.assign(row, patch);
      },
      delete: async (tableOrId: string, maybeId?: string) => {
        const id = maybeId ?? tableOrId;
        for (const rows of Object.values(tables)) {
          const index = rows.findIndex((row) => row._id === id);
          if (index >= 0) rows.splice(index, 1);
        }
      },
    },
    storage: { delete: async () => undefined },
  };
  return { ctx, tables };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown>) {
  const registered = fn as {
    _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
  };
  return registered._handler(ctx, args);
}

it("creates a billable reading only after an authorized proposal approval", async () => {
  const { ctx, tables } = fixture();
  const result = await invoke(approveAiProposal, ctx, {
    uploadId: "upload-a",
    switchId: "switch-a",
  });

  expect(result).toEqual({ readingId: "readings-new-1", kwh: 25 });
  expect(tables.readings).toHaveLength(2);
  expect(tables.readings[1]).toMatchObject({
    tenantId: "tenant-a",
    currValue: 125,
    prevValue: 100,
    kwh: 25,
    recordedBy: "user-a",
    via: "ai",
  });
  expect(tables.uploads[0]).toMatchObject({ status: "done", readingsCreated: 1 });
  expect(tables.events).toHaveLength(1);
  expect(tables.events[0]).toMatchObject({ type: "reading.ai_approved", actorId: "user-a" });
});

it("recalculates later readings when an earlier AI reading is approved", async () => {
  const { ctx, tables } = fixture();
  tables.readings.push({
    _id: "reading-next",
    switchId: "switch-a",
    tenantId: "tenant-a",
    year: 2026,
    month: 4,
    prevValue: 100,
    currValue: 160,
    kwh: 60,
  });

  await invoke(approveAiProposal, ctx, { uploadId: "upload-a", switchId: "switch-a" });

  expect(tables.readings.find((row) => row._id === "reading-next")).toMatchObject({
    prevValue: 125,
    kwh: 35,
  });
});

it.each([
  { status: "suspended", billingMode: "consumption" },
  { status: "active", billingMode: "fixed" },
])("refuses AI approval for a $status/$billingMode switch", async ({ status, billingMode }) => {
  const { ctx, tables } = fixture();
  Object.assign(tables.switches[0], { status, billingMode });

  await expect(invoke(approveAiProposal, ctx, {
    uploadId: "upload-a",
    switchId: "switch-a",
  })).rejects.toThrow("Switch is no longer an active consumption switch assigned to this cabinet and tenant");
  expect(tables.readings).toHaveLength(1);
  expect(tables.uploads[0].proposals).toMatchObject([{ status: "pending" }]);
});

it("rebases later meter readings when an upload's readings are removed", async () => {
  const { ctx, tables } = fixture();
  tables.readings.push(
    {
      _id: "reading-from-upload",
      switchId: "switch-a",
      tenantId: "tenant-a",
      clientId: "client-a",
      year: 2026,
      month: 3,
      prevValue: 100,
      currValue: 125,
      kwh: 25,
      uploadId: "upload-a",
    },
    {
      _id: "reading-after-upload",
      switchId: "switch-a",
      tenantId: "tenant-a",
      clientId: "client-a",
      year: 2026,
      month: 4,
      prevValue: 125,
      currValue: 160,
      kwh: 35,
    },
  );
  const fn = removeUpload as unknown as {
    _handler: (context: unknown, args: { id: "upload-a"; deleteReadings: true }) => Promise<unknown>;
  };

  await fn._handler(ctx, { id: "upload-a", deleteReadings: true });

  expect(tables.readings.find((row) => row._id === "reading-from-upload")).toBeUndefined();
  expect(tables.readings.find((row) => row._id === "reading-after-upload")).toMatchObject({
    prevValue: 100,
    kwh: 60,
  });
});

it("preflights upload-linked readings before deleting when the per-upload safety bound is exceeded", async () => {
  const { ctx, tables } = fixture();
  tables.readings.push(...Array.from({ length: 1_001 }, (_, index) => ({
    _id: `reading-upload-${index}`,
    switchId: "switch-a",
    tenantId: "tenant-a",
    year: 2026 + Math.floor(index / 12),
    month: (index % 12) + 1,
    prevValue: index,
    currValue: index + 1,
    kwh: 1,
    uploadId: "upload-a",
  })));

  await expect(invoke(removeUpload, ctx, { id: "upload-a", deleteReadings: true }))
    .rejects.toThrow(/Too many linked readings/);
  expect(tables.readings).toHaveLength(1_002);
  expect(tables.uploads).toHaveLength(1);
});

it("refuses to delete an upload when a corrupt reading association crosses tenant boundaries", async () => {
  const { ctx, tables } = fixture();
  tables.readings.push({
    _id: "reading-foreign-upload",
    switchId: "switch-a",
    tenantId: "tenant-b",
    year: 2026,
    month: 3,
    prevValue: 100,
    currValue: 125,
    kwh: 25,
    uploadId: "upload-a",
  });

  await expect(invoke(removeUpload, ctx, { id: "upload-a", deleteReadings: true }))
    .rejects.toThrow(/cross-tenant reading association/);
  expect(tables.readings).toHaveLength(2);
  expect(tables.uploads).toHaveLength(1);
});

it("rejects proposals without creating a reading", async () => {
  const { ctx, tables } = fixture();
  await invoke(rejectAiProposal, ctx, { uploadId: "upload-a", switchId: "switch-a" });

  expect(tables.readings).toHaveLength(1);
  expect(tables.uploads[0]).toMatchObject({ status: "done" });
  expect(tables.uploads[0].proposals).toMatchObject([
    { status: "rejected", reviewedBy: "user-a" },
  ]);
});

it("records a manual reading when an AI proposal is rejected with a typed value", async () => {
  const { ctx, tables } = fixture();
  await invoke(rejectAiProposal, ctx, {
    uploadId: "upload-a",
    switchId: "switch-a",
    manualValue: 130,
  });

  expect(tables.readings).toHaveLength(2);
  expect(tables.readings[1]).toMatchObject({ currValue: 130, prevValue: 100, via: "manual" });
  expect(tables.uploads[0].proposals).toMatchObject([{ status: "rejected" }]);
  expect(tables.events[0]).toMatchObject({ type: "reading.ai_rejected_manual" });
});

it("refuses an invalid manual value on reject and leaves the proposal pending", async () => {
  const { ctx, tables } = fixture();
  await expect(
    invoke(rejectAiProposal, ctx, { uploadId: "upload-a", switchId: "switch-a", manualValue: -5 }),
  ).rejects.toThrow(/whole number/);
  expect(tables.readings).toHaveLength(1);
});

it("rejects cross-tenant upload review", async () => {
  const { ctx, tables } = fixture("field_operator", "tenant-b");
  await expect(
    invoke(approveAiProposal, ctx, { uploadId: "upload-a", switchId: "switch-a" }),
  ).rejects.toThrow("Review item not found");
  expect(tables.readings).toHaveLength(1);
});

it("rejects proposal approval for a role without upload-review authority", async () => {
  const { ctx, tables } = fixture("collector");
  await expect(
    invoke(approveAiProposal, ctx, { uploadId: "upload-a", switchId: "switch-a" }),
  ).rejects.toThrow(/Forbidden/);
  expect(tables.readings).toHaveLength(1);
});

it("does not allow an already-approved proposal to create a second reading", async () => {
  const { ctx, tables } = fixture();
  await invoke(approveAiProposal, ctx, { uploadId: "upload-a", switchId: "switch-a" });
  await expect(
    invoke(approveAiProposal, ctx, { uploadId: "upload-a", switchId: "switch-a" }),
  ).rejects.toThrow(/Review item not found|no longer pending/);
  expect(tables.readings).toHaveLength(2);
});

it("rejects a duplicate reading for the same switch and period", async () => {
  const { ctx, tables } = fixture();
  tables.readings.push({
    _id: "reading-current",
    switchId: "switch-a",
    year: 2026,
    month: 3,
    currValue: 120,
  });
  await expect(
    invoke(approveAiProposal, ctx, { uploadId: "upload-a", switchId: "switch-a" }),
  ).rejects.toThrow("A reading already exists");
  expect(tables.readings).toHaveLength(2);
});

it("claims a pending upload once so overlapping workers cannot process it twice", async () => {
  const { ctx, tables } = fixture();
  tables.uploads[0].status = "pending";

  await expect(invoke(claimUpload, ctx, { uploadId: "upload-a" })).resolves.toBe(true);
  await expect(invoke(claimUpload, ctx, { uploadId: "upload-a" })).resolves.toBe(false);
  expect(tables.uploads[0]).toMatchObject({ status: "processing", processingAttempts: 1 });
  expect(tables.uploads[0].processedAt).toBeGreaterThan(0);
});

it("does not claim an upload after tenant deletion starts", async () => {
  const { ctx, tables } = fixture();
  tables.uploads[0].status = "pending";
  tables.tenants[0].deletionStartedAt = 1;

  await expect(invoke(claimUpload, ctx, { uploadId: "upload-a" })).resolves.toBe(false);
  expect(tables.uploads[0].status).toBe("pending");
});

it("does not persist an in-flight AI response or status change after tenant archival", async () => {
  const { ctx, tables } = fixture();
  tables.tenants[0].archived = true;
  tables.uploads[0].status = "processing";
  const originalProposals = tables.uploads[0].proposals;

  await expect(invoke(saveAiProposals, ctx, {
    uploadId: "upload-a",
    proposals: [{
      switchId: "switch-a",
      switchCode: "SW-1",
      meterValue: 125,
      confidence: 0.9,
    }],
  })).resolves.toBeNull();
  await invoke(markUpload, ctx, {
    uploadId: "upload-a",
    status: "failed",
    error: "provider failed",
  });

  expect(tables.uploads[0].status).toBe("processing");
  expect(tables.uploads[0].proposals).toBe(originalProposals);
});

it("recovers a stale processing lease and increments its bounded attempt count", async () => {
  const { ctx, tables } = fixture();
  Object.assign(tables.uploads[0], {
    status: "processing",
    processedAt: 0,
    processingAttempts: 1,
  });

  await expect(invoke(nextPendingUpload, ctx, {})).resolves.toBe("upload-a");
  await expect(invoke(claimUpload, ctx, { uploadId: "upload-a" })).resolves.toBe(true);
  expect(tables.uploads[0]).toMatchObject({ status: "processing", processingAttempts: 2 });
  expect(tables.uploads[0].processedAt).toBeGreaterThan(0);
});

it("marks a repeatedly abandoned upload failed instead of retrying forever", async () => {
  const { ctx, tables } = fixture();
  Object.assign(tables.uploads[0], {
    status: "processing",
    processedAt: 0,
    processingAttempts: 3,
  });

  await expect(invoke(nextPendingUpload, ctx, {})).resolves.toBe("upload-a");
  await expect(invoke(claimUpload, ctx, { uploadId: "upload-a" })).resolves.toBe(false);
  expect(tables.uploads[0]).toMatchObject({
    status: "failed",
    error: "Worker stopped unexpectedly 3 times; retry limit reached",
  });
});
