import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { ROLES } from "./schema";

export const MAX_COLLECTOR_ASSIGNMENTS = 100;
const MAX_CLIENT_ZONE_ASSETS = 100;
export const MAX_COLLECTOR_TOPOLOGY_ROWS = 2_000;

export type CollectorZoneScope =
  | { available: true; myZones: string[]; zoneByClient: Map<string, string> | null }
  | { available: false };

export type CollectorAssignedZones =
  | { available: true; zones: string[] }
  | { available: false };

export type ClientCollectionZoneReadBudget = {
  assetsRemaining: number;
  cabinetsRemaining: number;
};

/** Resolve only the caller's tenant-scoped collection assignments. */
export async function collectorAssignedZones(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
): Promise<CollectorAssignedZones> {
  const assignments = await ctx.db
    .query("zoneStaffAssignments")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(MAX_COLLECTOR_ASSIGNMENTS + 1);
  if (assignments.length > MAX_COLLECTOR_ASSIGNMENTS) return { available: false };
  return {
    available: true,
    zones: [...new Set(assignments
      .filter((assignment) => assignment.tenantId === tenantId && assignment.kind === "collector")
      .map((assignment) => assignment.zone))],
  };
}

/** Resolve the existing cable-first, then switch, client collection zone. */
export async function firstClientCollectionZone(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
  readBudget?: ClientCollectionZoneReadBudget,
): Promise<string | undefined> {
  let cables: Doc<"tvCables">[];
  let switches: Doc<"switches">[];
  if (readBudget) {
    const cableLimit = Math.min(MAX_CLIENT_ZONE_ASSETS, readBudget.assetsRemaining);
    cables = await ctx.db.query("tvCables")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .take(cableLimit + 1);
    if (cables.length > cableLimit) {
      throw new Error("Collector client-search topology exceeds the safe read budget");
    }
    readBudget.assetsRemaining -= cables.length;

    const switchLimit = Math.min(MAX_CLIENT_ZONE_ASSETS, readBudget.assetsRemaining);
    switches = await ctx.db.query("switches")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .take(switchLimit + 1);
    if (switches.length > switchLimit) {
      throw new Error("Collector client-search topology exceeds the safe read budget");
    }
    readBudget.assetsRemaining -= switches.length;
  } else {
    [cables, switches] = await Promise.all([
      ctx.db.query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", clientId))
        .take(MAX_CLIENT_ZONE_ASSETS + 1),
      ctx.db.query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", clientId))
        .take(MAX_CLIENT_ZONE_ASSETS + 1),
    ]);
  }
  if (cables.length > MAX_CLIENT_ZONE_ASSETS || switches.length > MAX_CLIENT_ZONE_ASSETS) {
    throw new Error("Client service topology exceeds the safe collector authorization limit");
  }
  const assets = [...cables, ...switches];
  if (assets.some((asset) => asset.tenantId !== tenantId)) {
    throw new Error("Client service topology contains an inconsistent tenant reference");
  }
  const cabinetIds = [...new Set(assets.map((asset) => asset.cabinetId))];
  if (readBudget && cabinetIds.length > readBudget.cabinetsRemaining) {
    throw new Error("Collector client-search topology exceeds the safe read budget");
  }
  const cabinets = await Promise.all(cabinetIds.map((id) => ctx.db.get(id)));
  if (readBudget) readBudget.cabinetsRemaining -= cabinetIds.length;
  if (cabinets.some((cabinet) => !cabinet || cabinet.tenantId !== tenantId)) {
    throw new Error("Client service topology contains an invalid cabinet reference");
  }
  return cabinets.find((cabinet) => cabinet?.zone)?.zone;
}

/** Legacy bounded topology map used for multi-client/ambiguous search fallbacks. */
export async function collectorZoneScope(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
): Promise<CollectorZoneScope> {
  const assigned = await collectorAssignedZones(ctx, tenantId, userId);
  if (!assigned.available) return { available: false };
  const myZones = assigned.zones;
  if (myZones.length === 0) return { available: true, myZones, zoneByClient: null };

  const [cables, switches, cabinets] = await Promise.all([
    ctx.db.query("tvCables").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(MAX_COLLECTOR_TOPOLOGY_ROWS + 1),
    ctx.db.query("switches").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(MAX_COLLECTOR_TOPOLOGY_ROWS + 1),
    ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(MAX_COLLECTOR_TOPOLOGY_ROWS + 1),
  ]);
  if (cables.length > MAX_COLLECTOR_TOPOLOGY_ROWS || switches.length > MAX_COLLECTOR_TOPOLOGY_ROWS || cabinets.length > MAX_COLLECTOR_TOPOLOGY_ROWS) {
    return { available: false };
  }
  const cabinetById = new Map(cabinets.map((cabinet) => [cabinet._id, cabinet]));
  const cabinetIdsByClient = new Map<Id<"clients">, Id<"cabinets">[]>();
  for (const asset of [...cables, ...switches]) {
    if (asset.tenantId !== tenantId) continue;
    const ids = cabinetIdsByClient.get(asset.clientId) ?? [];
    ids.push(asset.cabinetId);
    cabinetIdsByClient.set(asset.clientId, ids);
  }
  const zoneByClient = new Map<string, string>();
  for (const [clientId, cabinetIds] of cabinetIdsByClient) {
    for (const cabinetId of cabinetIds) {
      const cabinet = cabinetById.get(cabinetId);
      if (cabinet?.tenantId === tenantId && cabinet.zone) {
        zoneByClient.set(clientId, cabinet.zone);
        break;
      }
    }
  }
  return { available: true, myZones, zoneByClient };
}

/**
 * Enforce the same collector-zone boundary used by the Bills collection
 * worklist at the authoritative payment write. Administrators retain their
 * tenant-wide workflow. As in the existing UI contract, collectors without
 * any collector-zone assignment retain tenant-wide access.
 */
export async function assertCollectorCanCollectClient(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
): Promise<void> {
  if (!(await collectorCanAccessClient(ctx, user, tenantId, clientId))) {
    throw new Error("This client is outside your assigned collection zones");
  }
}

/** Read-side form of the collector zone policy; false can be returned as not-found. */
export async function collectorCanAccessClient(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
): Promise<boolean> {
  if (user.role !== ROLES.COLLECTOR) return true;

  const assigned = await collectorAssignedZones(ctx, tenantId, user._id);
  if (!assigned.available) throw new Error("Collector zone assignments exceed the safe limit");
  if (assigned.zones.length === 0) return true;
  const zone = await firstClientCollectionZone(ctx, tenantId, clientId);
  return zone !== undefined && assigned.zones.includes(zone);
}
