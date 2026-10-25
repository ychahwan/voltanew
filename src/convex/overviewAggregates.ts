import { TableAggregate } from "@convex-dev/aggregate";
import { customCtx, customMutation } from "convex-helpers/server/customFunctions";
import { Triggers } from "convex-helpers/server/triggers";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import { components } from "./_generated/api";
import {
  internalMutation as rawInternalMutation,
  mutation as rawMutation,
} from "./_generated/server";
import {
  billPeriodAnalyticsTrigger,
  expenseAnalyticsTrigger,
  paymentPeriodAnalyticsTrigger,
  paymentTotalsTrigger,
} from "./financialAggregates";

const clientCounts = new TableAggregate<{
  Namespace: Id<"tenants">;
  Key: Doc<"clients">["status"];
  DataModel: DataModel;
  TableName: "clients";
}>(components.clientCounts, {
  namespace: (client) => client.tenantId,
  sortKey: (client) => client.status,
});

const cabinetCounts = new TableAggregate<{
  Namespace: Id<"tenants">;
  Key: Doc<"cabinets">["status"];
  DataModel: DataModel;
  TableName: "cabinets";
}>(components.cabinetCounts, {
  namespace: (cabinet) => cabinet.tenantId,
  sortKey: (cabinet) => cabinet.status,
});

const tvCableCounts = new TableAggregate<{
  Namespace: Id<"tenants">;
  Key: Doc<"tvCables">["status"];
  DataModel: DataModel;
  TableName: "tvCables";
}>(components.tvCableCounts, {
  namespace: (cable) => cable.tenantId,
  sortKey: (cable) => cable.status,
});

const switchCounts = new TableAggregate<{
  Namespace: Id<"tenants">;
  Key: Doc<"switches">["status"];
  DataModel: DataModel;
  TableName: "switches";
}>(components.switchCounts, {
  namespace: (networkSwitch) => networkSwitch.tenantId,
  sortKey: (networkSwitch) => networkSwitch.status,
});

const readingPeriodCounts = new TableAggregate<{
  Namespace: Id<"tenants">;
  Key: number;
  DataModel: DataModel;
  TableName: "readings";
}>(components.readingPeriodCounts, {
  namespace: (reading) => reading.tenantId,
  sortKey: (reading) => reading.year * 100 + reading.month,
});

const triggers = new Triggers<DataModel>();
triggers.register("clients", clientCounts.idempotentTrigger());
triggers.register("cabinets", cabinetCounts.idempotentTrigger());
triggers.register("tvCables", tvCableCounts.idempotentTrigger());
triggers.register("switches", switchCounts.idempotentTrigger());
triggers.register("readings", readingPeriodCounts.idempotentTrigger());
triggers.register("payments", paymentTotalsTrigger);
triggers.register("bills", billPeriodAnalyticsTrigger);
triggers.register("payments", paymentPeriodAnalyticsTrigger);
triggers.register("expenses", expenseAnalyticsTrigger);

/** Client, cabinet, payment, bill, and expense writes use these builders to keep rollups atomic. */
export const mutation = customMutation(rawMutation, customCtx(triggers.wrapDB));
export const internalMutation = customMutation(
  rawInternalMutation,
  customCtx(triggers.wrapDB),
);

export async function countTenantClientStatuses(
  ctx: Parameters<typeof clientCounts.countBatch>[0],
  tenantId: Id<"tenants">,
) {
  return await clientCounts.countBatch(ctx, [
    { namespace: tenantId, bounds: { eq: "active" } },
    { namespace: tenantId, bounds: { eq: "suspended" } },
    { namespace: tenantId, bounds: { eq: "archived" } },
  ]);
}

export async function countTenantCabinetStatuses(
  ctx: Parameters<typeof cabinetCounts.countBatch>[0],
  tenantId: Id<"tenants">,
) {
  return await cabinetCounts.countBatch(ctx, [
    { namespace: tenantId, bounds: { eq: "operational" } },
    { namespace: tenantId, bounds: { eq: "maintenance" } },
    { namespace: tenantId, bounds: { eq: "offline" } },
  ]);
}

export async function countTenantTvCableStatuses(
  ctx: Parameters<typeof tvCableCounts.countBatch>[0],
  tenantId: Id<"tenants">,
) {
  return await tvCableCounts.countBatch(ctx, [
    { namespace: tenantId, bounds: { eq: "active" } },
    { namespace: tenantId, bounds: { eq: "suspended" } },
    { namespace: tenantId, bounds: { eq: "archived" } },
  ]);
}

export async function countTenantSwitchStatuses(
  ctx: Parameters<typeof switchCounts.countBatch>[0],
  tenantId: Id<"tenants">,
) {
  return await switchCounts.countBatch(ctx, [
    { namespace: tenantId, bounds: { eq: "active" } },
    { namespace: tenantId, bounds: { eq: "suspended" } },
    { namespace: tenantId, bounds: { eq: "archived" } },
  ]);
}

export async function countTenantReadingPeriod(
  ctx: Parameters<typeof readingPeriodCounts.count>[0],
  tenantId: Id<"tenants">,
  year: number,
  month: number,
) {
  return await readingPeriodCounts.count(ctx, {
    namespace: tenantId,
    bounds: { eq: year * 100 + month },
  });
}

export async function indexClientForBackfill(
  ctx: Parameters<typeof clientCounts.insertIfDoesNotExist>[0],
  client: Doc<"clients">,
) {
  await clientCounts.insertIfDoesNotExist(ctx, client);
}

export async function indexCabinetForBackfill(
  ctx: Parameters<typeof cabinetCounts.insertIfDoesNotExist>[0],
  cabinet: Doc<"cabinets">,
) {
  await cabinetCounts.insertIfDoesNotExist(ctx, cabinet);
}

export async function indexTvCableForBackfill(
  ctx: Parameters<typeof tvCableCounts.insertIfDoesNotExist>[0],
  cable: Doc<"tvCables">,
) {
  await tvCableCounts.insertIfDoesNotExist(ctx, cable);
}

export async function indexSwitchForBackfill(
  ctx: Parameters<typeof switchCounts.insertIfDoesNotExist>[0],
  networkSwitch: Doc<"switches">,
) {
  await switchCounts.insertIfDoesNotExist(ctx, networkSwitch);
}

export async function indexReadingForBackfill(
  ctx: Parameters<typeof readingPeriodCounts.insertIfDoesNotExist>[0],
  reading: Doc<"readings">,
) {
  await readingPeriodCounts.insertIfDoesNotExist(ctx, reading);
}
