import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { normalizePhone } from "./auth/phonePassword";

const MAX_CLIENT_NAME_MATCHES = 50;

export type TenantClientSearchResult =
  | { status: "found"; client: Doc<"clients"> }
  | { status: "none" | "ambiguous" };

/** Resolve one tenant-owned client for bill/collection search without loading a directory. */
export async function resolveTenantClientSearch(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  rawSearch: string,
): Promise<TenantClientSearchResult> {
  const search = rawSearch.trim();
  if (!search) return { status: "none" };

  const code = search.toUpperCase();
  if (/^CL-[A-Z0-9-]+$/.test(code)) {
    const matches = await ctx.db.query("clients")
      .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId).eq("code", code))
      .take(2);
    return matches.length === 1
      ? { status: "found", client: matches[0] }
      : { status: matches.length > 1 ? "ambiguous" : "none" };
  }

  const digits = search.replace(/\D/g, "");
  if (/^[+\d ().-]+$/.test(search) && digits.length >= 7) {
    const normalizedSearch = digits.startsWith("961") && !search.startsWith("+")
      ? `+${digits}`
      : search;
    try {
      const phone = normalizePhone(normalizedSearch);
      const matches = await ctx.db.query("clients")
        .withIndex("by_tenant_phone", (q) => q.eq("tenantId", tenantId).eq("phone", phone))
        .take(2);
      return matches.length === 1
        ? { status: "found", client: matches[0] }
        : { status: matches.length > 1 ? "ambiguous" : "none" };
    } catch {
      return { status: "none" };
    }
  }

  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (search.length < 2 || terms.some((term) => !/\p{L}/u.test(term))) {
    return { status: "none" };
  }

  // Search each token against both name fields. Intersecting tenant-scoped
  // candidate IDs supports a first + family name while bounding every index
  // read. Overflow fails closed so a truncated result can never be mistaken
  // for a unique client.
  let matchingIds: Set<Id<"clients">> | undefined;
  for (const term of terms.slice(0, 5)) {
    const [firstNames, familyNames] = await Promise.all([
      ctx.db.query("clients")
        .withSearchIndex("search_name", (q) => q.search("name", term).eq("tenantId", tenantId))
        .take(MAX_CLIENT_NAME_MATCHES + 1),
      ctx.db.query("clients")
        .withSearchIndex("search_family", (q) => q.search("family", term).eq("tenantId", tenantId))
        .take(MAX_CLIENT_NAME_MATCHES + 1),
    ]);
    if (firstNames.length > MAX_CLIENT_NAME_MATCHES || familyNames.length > MAX_CLIENT_NAME_MATCHES) {
      return { status: "ambiguous" };
    }
    const idsForTerm = new Set(
      [...firstNames, ...familyNames]
        .filter((client) => client.tenantId === tenantId)
        .map((client) => client._id),
    );
    matchingIds = matchingIds
      ? new Set([...matchingIds].filter((id) => idsForTerm.has(id)))
      : idsForTerm;
    if (matchingIds.size === 0) return { status: "none" };
  }

  if (terms.length > 5 || !matchingIds || matchingIds.size !== 1) {
    return { status: matchingIds && matchingIds.size > 1 ? "ambiguous" : "none" };
  }
  const clientId = [...matchingIds][0];
  const client = await ctx.db.get(clientId);
  return client?.tenantId === tenantId
    ? { status: "found", client }
    : { status: "none" };
}
