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
import type * as auth from "../auth.js";
import type * as auth_phonePassword from "../auth/phonePassword.js";
import type * as billNumbers from "../billNumbers.js";
import type * as bills from "../bills.js";
import type * as bootstrap from "../bootstrap.js";
import type * as cabinets from "../cabinets.js";
import type * as clientBalance from "../clientBalance.js";
import type * as clients from "../clients.js";
import type * as demo from "../demo.js";
import type * as demoData from "../demoData.js";
import type * as events from "../events.js";
import type * as expenses from "../expenses.js";
import type * as http from "../http.js";
import type * as jobLogs from "../jobLogs.js";
import type * as jobLogsInternal from "../jobLogsInternal.js";
import type * as network from "../network.js";
import type * as notifications from "../notifications.js";
import type * as overrideReconcile from "../overrideReconcile.js";
import type * as overview from "../overview.js";
import type * as payments from "../payments.js";
import type * as platform from "../platform.js";
import type * as readings from "../readings.js";
import type * as roles from "../roles.js";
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
  auth: typeof auth;
  "auth/phonePassword": typeof auth_phonePassword;
  billNumbers: typeof billNumbers;
  bills: typeof bills;
  bootstrap: typeof bootstrap;
  cabinets: typeof cabinets;
  clientBalance: typeof clientBalance;
  clients: typeof clients;
  demo: typeof demo;
  demoData: typeof demoData;
  events: typeof events;
  expenses: typeof expenses;
  http: typeof http;
  jobLogs: typeof jobLogs;
  jobLogsInternal: typeof jobLogsInternal;
  network: typeof network;
  notifications: typeof notifications;
  overrideReconcile: typeof overrideReconcile;
  overview: typeof overview;
  payments: typeof payments;
  platform: typeof platform;
  readings: typeof readings;
  roles: typeof roles;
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

export declare const components: {};
