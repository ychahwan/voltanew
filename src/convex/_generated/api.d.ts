/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as adminSetTempPassword from "../adminSetTempPassword.js";
import type * as aiReading from "../aiReading.js";
import type * as analyst from "../analyst.js";
import type * as apkHosting from "../apkHosting.js";
import type * as auth from "../auth.js";
import type * as auth_phonePassword from "../auth/phonePassword.js";
import type * as billNumbers from "../billNumbers.js";
import type * as bills from "../bills.js";
import type * as bootstrap from "../bootstrap.js";
import type * as cabinets from "../cabinets.js";
import type * as clientAccess from "../clientAccess.js";
import type * as clientBalance from "../clientBalance.js";
import type * as clientDirectorySearch from "../clientDirectorySearch.js";
import type * as clients from "../clients.js";
import type * as collectionScope from "../collectionScope.js";
import type * as crons from "../crons.js";
import type * as demo from "../demo.js";
import type * as demoData from "../demoData.js";
import type * as events from "../events.js";
import type * as expenses from "../expenses.js";
import type * as financialAggregates from "../financialAggregates.js";
import type * as http from "../http.js";
import type * as internet from "../internet.js";
import type * as jobLogs from "../jobLogs.js";
import type * as jobLogsInternal from "../jobLogsInternal.js";
import type * as jobSchedules from "../jobSchedules.js";
import type * as network from "../network.js";
import type * as notes from "../notes.js";
import type * as notifications from "../notifications.js";
import type * as overrideReconcile from "../overrideReconcile.js";
import type * as overview from "../overview.js";
import type * as overviewAggregates from "../overviewAggregates.js";
import type * as overviewRollups from "../overviewRollups.js";
import type * as payments from "../payments.js";
import type * as platform from "../platform.js";
import type * as readings from "../readings.js";
import type * as roles from "../roles.js";
import type * as rollupStatus from "../rollupStatus.js";
import type * as seed from "../seed.js";
import type * as settings from "../settings.js";
import type * as storageReferences from "../storageReferences.js";
import type * as storageUploads from "../storageUploads.js";
import type * as tasks from "../tasks.js";
import type * as tenantAdmin from "../tenantAdmin.js";
import type * as tenants from "../tenants.js";
import type * as users from "../users.js";
import type * as whatsapp from "../whatsapp.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  adminSetTempPassword: typeof adminSetTempPassword;
  aiReading: typeof aiReading;
  analyst: typeof analyst;
  apkHosting: typeof apkHosting;
  auth: typeof auth;
  "auth/phonePassword": typeof auth_phonePassword;
  billNumbers: typeof billNumbers;
  bills: typeof bills;
  bootstrap: typeof bootstrap;
  cabinets: typeof cabinets;
  clientAccess: typeof clientAccess;
  clientBalance: typeof clientBalance;
  clientDirectorySearch: typeof clientDirectorySearch;
  clients: typeof clients;
  collectionScope: typeof collectionScope;
  crons: typeof crons;
  demo: typeof demo;
  demoData: typeof demoData;
  events: typeof events;
  expenses: typeof expenses;
  financialAggregates: typeof financialAggregates;
  http: typeof http;
  internet: typeof internet;
  jobLogs: typeof jobLogs;
  jobLogsInternal: typeof jobLogsInternal;
  jobSchedules: typeof jobSchedules;
  network: typeof network;
  notes: typeof notes;
  notifications: typeof notifications;
  overrideReconcile: typeof overrideReconcile;
  overview: typeof overview;
  overviewAggregates: typeof overviewAggregates;
  overviewRollups: typeof overviewRollups;
  payments: typeof payments;
  platform: typeof platform;
  readings: typeof readings;
  roles: typeof roles;
  rollupStatus: typeof rollupStatus;
  seed: typeof seed;
  settings: typeof settings;
  storageReferences: typeof storageReferences;
  storageUploads: typeof storageUploads;
  tasks: typeof tasks;
  tenantAdmin: typeof tenantAdmin;
  tenants: typeof tenants;
  users: typeof users;
  whatsapp: typeof whatsapp;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  clientCounts: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"clientCounts">;
  cabinetCounts: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"cabinetCounts">;
  tvCableCounts: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"tvCableCounts">;
  switchCounts: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"switchCounts">;
  readingPeriodCounts: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"readingPeriodCounts">;
  paymentTotals: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"paymentTotals">;
  migrations: import("@convex-dev/migrations/_generated/component.js").ComponentApi<"migrations">;
};
