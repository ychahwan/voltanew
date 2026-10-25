import { describe, expect, it, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { getVerifiedStorageUrl } from "../storageUploads";

function fixture(claims: Array<Record<string, unknown>>) {
  const getUrl = vi.fn(async () => "https://storage.example/file");
  const ctx = {
    db: {
      query: (table: string) => ({
        withIndex: (index: string, select: (q: unknown) => unknown) => {
          expect(table).toBe("uploadIntents");
          expect(index).toBe("by_storage");
          const q = { eq: () => q };
          select(q);
          return { take: async (count: number) => claims.slice(0, count) };
        },
      }),
    },
    storage: { getUrl },
  };
  return { ctx, getUrl };
}

const expected = {
  storageId: "storage-a" as Id<"_storage">,
  tenantId: "tenant-a" as Id<"tenants">,
  kind: "meterPhoto" as const,
};
const validClaim = {
  tenantId: "tenant-a",
  kind: "meterPhoto",
  storageId: "storage-a",
  consumedAt: 10,
};

describe("verified stored-file URL resolution", () => {
  it("returns a URL only for one consumed claim matching tenant and purpose", async () => {
    const { ctx, getUrl } = fixture([validClaim]);
    await expect(getVerifiedStorageUrl(ctx as never, expected))
      .resolves.toBe("https://storage.example/file");
    expect(getUrl).toHaveBeenCalledOnce();
  });

  it.each([
    ["missing claim", []],
    ["foreign tenant", [{ ...validClaim, tenantId: "tenant-b" }]],
    ["wrong purpose", [{ ...validClaim, kind: "taskImage" }]],
    ["pending claim", [{ ...validClaim, consumedAt: undefined }]],
    ["ambiguous duplicate claims", [validClaim, validClaim]],
  ])("withholds a file URL for %s", async (_name, claims) => {
    const { ctx, getUrl } = fixture(claims);
    await expect(getVerifiedStorageUrl(ctx as never, expected)).resolves.toBeNull();
    expect(getUrl).not.toHaveBeenCalled();
  });
});
