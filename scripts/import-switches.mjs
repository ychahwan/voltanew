import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { parse } from "csv-parse/sync";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";

const { values } = parseArgs({ options: {
  tenant: { type: "string" }, file: { type: "string", default: "csv/switches.csv" },
  clients: { type: "string", default: "csv/clients.csv" }, apply: { type: "boolean", default: false },
}});
if (!values.tenant) throw new Error("--tenant is required");
const csvRows = parse(readFileSync(values.file), { columns: true, bom: true, skip_empty_lines: true });
const clientRows = parse(readFileSync(values.clients), { columns: true, bom: true, skip_empty_lines: true });
if (Object.keys(csvRows[0] ?? {}).sort().join(",") !== "CounterAmps,Currentcounter,cabinet code,cable code,client phone") {
  throw new Error("Expected Currentcounter,CounterAmps,client phone,cable code,cabinet code columns");
}
if (Object.keys(clientRows[0] ?? {}).sort().join(",") !== "Address,Code,Family,Name,Phone") {
  throw new Error("Expected Phone,Name,Family,Code,Address columns in clients CSV");
}
if (csvRows.length !== clientRows.length) throw new Error("switches.csv and clients.csv must have the same row count");

const profileKey = (row) => [row.Phone ?? row.phone, row.Name ?? row.name, row.Family ?? row.family ?? "", row.Address ?? row.address]
  .map((value) => String(value ?? "").trim()).join("\0");
const rows = csvRows.map((row, index) => {
  const sourceClient = clientRows[index];
  const phone = row["client phone"].trim();
  if (phone !== sourceClient.Phone.trim()) throw new Error(`Phone/order mismatch at CSV row ${index + 2}`);
  const cabinetCode = row["cabinet code"].trim().toUpperCase();
  const cableCode = row["cable code"].trim().toUpperCase();
  const capacity = Number(row.CounterAmps.trim());
  if (!/^\+\d{7,15}$/.test(phone) || !cabinetCode || !cableCode || !Number.isInteger(capacity) || capacity < 1) {
    throw new Error(`Invalid switch data on CSV row ${index + 2}`);
  }
  return { phone, sourceClient, cabinetCode, cableCode, capacity, code: `SW-${cabinetCode}-${cableCode}`, currentCounter: row.Currentcounter.trim(), csvLine: index + 2 };
});
const originalCodes = new Set(rows.map((row) => row.code));
const usedCodes = new Set();
const adjustments = [];
for (const row of rows) {
  if (usedCodes.has(row.code)) {
    const numericCable = /^(\d+)$/.exec(row.cableCode);
    if (!numericCable) throw new Error(`Duplicate switch ${row.code} has a nonnumeric cable code and cannot be incremented`);
    let next = Number(numericCable[1]) + 1;
    while (true) {
      const cableCode = String(next).padStart(numericCable[1].length, "0");
      const code = `SW-${row.cabinetCode}-${cableCode}`;
      if (!originalCodes.has(code) && !usedCodes.has(code)) {
        adjustments.push({ line: row.csvLine, from: row.code, to: code });
        row.cableCode = cableCode;
        row.code = code;
        break;
      }
      next++;
    }
  }
  usedCodes.add(row.code);
}

const client = new ConvexHttpClient(process.env.VITE_CONVEX_URL);
const auth = await client.action(anyApi.auth.signIn, {
  provider: "phonepassword",
  params: { flow: "signIn", phone: process.env.OWNER_PHONE, password: process.env.OWNER_PASSWORD },
});
if (!auth.tokens?.token) throw new Error("Sign-in did not return a session");
client.setAuth(auth.tokens.token);
let created = 0;
try {
  const user = await client.query(anyApi.users.me, {});
  if (user.mustChangePassword) throw new Error("Account requires password rotation");
  if (user.tenantId !== values.tenant) throw new Error("Signed-in account is not operating in the requested tenant. Select that workspace in the app before importing.");
  const tenant = user.role === "platform_admin"
    ? await client.query(anyApi.tenants.getForPlatform, { tenantId: values.tenant })
    : await client.query(anyApi.tenants.myTenant, {});
  if (!tenant || tenant._id !== values.tenant) throw new Error("Tenant could not be verified");

  const [clients, cabinets, existingSwitches, settings] = await Promise.all([
    client.query(anyApi.clients.list, {}),
    client.query(anyApi.cabinets.list, {}),
    client.query(anyApi.network.listSwitches, {}),
    client.query(anyApi.settings.get, {}),
  ]);
  const clientByProfile = new Map();
  for (const row of clientRows) {
    const matches = clients.filter((item) => profileKey(item) === profileKey(row));
    if (matches.length !== 1) throw new Error(`Client profile must resolve to one tenant client: ${row.Name} ${row.Family} (${row.Phone})`);
    clientByProfile.set(profileKey(row), matches[0]);
  }
  const cabinetsByCode = new Map();
  for (const cabinet of cabinets) {
    const code = cabinet.code.trim().toUpperCase();
    if (cabinetsByCode.has(code)) throw new Error(`Duplicate cabinet code in tenant: ${code}`);
    cabinetsByCode.set(code, cabinet);
  }
  const typesByCapacity = new Map();
  for (const item of settings.switchTypes ?? []) {
    const label = `${item.capacity}A${item.kind === "triphase" ? "-3Φ" : ""}`;
    const labels = typesByCapacity.get(item.capacity) ?? [];
    labels.push(label);
    typesByCapacity.set(item.capacity, labels);
  }
  const pending = [];
  for (const row of rows) {
    const cabinet = cabinetsByCode.get(row.cabinetCode);
    if (!cabinet || cabinet.kind !== "electricity") throw new Error(`Electricity cabinet ${row.cabinetCode} not found in tenant`);
    const typeLabels = typesByCapacity.get(row.capacity) ?? [];
    if (typeLabels.length !== 1) throw new Error(`Amperage ${row.capacity} must resolve to exactly one tenant switch type`);
    row.clientId = clientByProfile.get(profileKey(row.sourceClient))._id;
    row.cabinetId = cabinet._id;
    row.type = typeLabels[0];
    const matches = existingSwitches.filter((item) => item.code === row.code);
    if (matches.length > 1) throw new Error(`Duplicate existing switch code ${row.code}`);
    if (matches.length) {
      const item = matches[0];
      if (item.clientId !== row.clientId || item.cabinetId !== row.cabinetId || item.cableCode !== row.cableCode || item.type !== row.type || item.billingMode !== "consumption" || (item.priceMode ?? "official") !== "official") {
        throw new Error(`Existing switch conflicts with CSV code ${row.code}`);
      }
    } else pending.push(row);
  }
  console.log(JSON.stringify({ deployment: process.env.VITE_CONVEX_URL, tenant: tenant.name, tenantId: tenant._id, csvRows: rows.length, existing: rows.length - pending.length, toCreate: pending.length, adjustedDuplicateCodes: adjustments, billingMode: "consumption", priceMode: "official", ignoredColumn: "Currentcounter", apply: values.apply }));
  if (values.apply) {
    for (const row of pending) {
      await client.mutation(anyApi.network.createSwitch, {
        clientId: row.clientId,
        cabinetId: row.cabinetId,
        code: row.code,
        cableCode: row.cableCode,
        type: row.type,
        billingMode: "consumption",
        priceMode: "official",
      });
      created++;
      if (created % 50 === 0 || created === pending.length) console.log(`Created ${created}/${pending.length}`);
    }
    const after = await client.query(anyApi.network.listSwitches, {});
    for (const row of rows) {
      if (!after.some((item) => item.code === row.code && item.clientId === row.clientId && item.cabinetId === row.cabinetId && item.type === row.type && item.billingMode === "consumption" && (item.priceMode ?? "official") === "official")) {
        throw new Error(`Verification failed for switch ${row.code}`);
      }
    }
    console.log(`Verified all ${rows.length} CSV switches`);
  }
} catch (error) {
  console.error(`Stopped after ${created} confirmed creations. ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.action(anyApi.auth.signOut, {}).catch(() => {});
}
