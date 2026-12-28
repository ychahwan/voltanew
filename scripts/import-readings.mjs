import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { parse } from "csv-parse/sync";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";

const { values } = parseArgs({ options: {
  tenant: { type: "string" }, file: { type: "string", default: "csv/switches.csv" },
  year: { type: "string", default: "2026" }, month: { type: "string", default: "12" },
  column: { type: "string", default: "Currentcounter" },
  apply: { type: "boolean", default: false },
}});
if (!values.tenant) throw new Error("--tenant is required");
const year = Number(values.year);
const month = Number(values.month);
if (!Number.isInteger(year) || year < 1900 || year > 9999 || !Number.isInteger(month) || month < 1 || month > 12) {
  throw new Error("Invalid reading period");
}
const csvRows = parse(readFileSync(values.file), { columns: true, bom: true, skip_empty_lines: true });
const snakeCaseCsv = csvRows[0]?.cabinet_code !== undefined;
const expectedHeaders = snakeCaseCsv
  ? "amperage,cabinet_code,cable_code,client_phone,current_counter,last_counter"
  : "CounterAmps,Currentcounter,cabinet code,cable code,client phone";
if (Object.keys(csvRows[0] ?? {}).sort().join(",") !== expectedHeaders) throw new Error(`Unexpected switches CSV columns; expected ${expectedHeaders}`);
const cabinetColumn = snakeCaseCsv ? "cabinet_code" : "cabinet code";
const cableColumn = snakeCaseCsv ? "cable_code" : "cable code";
const valueColumn = values.column;
if (csvRows.some((row) => row[valueColumn] === undefined)) throw new Error(`Column ${valueColumn} is missing from the switches CSV`);
const rows = csvRows.map((row, index) => {
  const cabinetCode = row[cabinetColumn].trim().toUpperCase();
  const cableCode = row[cableColumn].trim().toUpperCase();
  const currValue = Number(row[valueColumn].trim());
  if (!cabinetCode || !cableCode || !Number.isSafeInteger(currValue) || currValue < 0) {
    throw new Error(`Invalid switch code or ${valueColumn} on CSV row ${index + 2}`);
  }
  return { cabinetCode, cableCode, code: `SW-${cabinetCode}-${cableCode}`, currValue, csvLine: index + 2 };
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
  if (!["field_operator", "tenant_admin", "platform_admin"].includes(user.role)) throw new Error("This account is not authorized to record readings");
  const tenant = user.role === "platform_admin"
    ? await client.query(anyApi.tenants.getForPlatform, { tenantId: values.tenant })
    : await client.query(anyApi.tenants.myTenant, {});
  if (!tenant || tenant._id !== values.tenant) throw new Error("Tenant could not be verified");

  const switches = await client.query(anyApi.network.listSwitches, {});
  const switchByCode = new Map();
  for (const sw of switches) {
    if (switchByCode.has(sw.code)) throw new Error(`Duplicate switch code in tenant: ${sw.code}`);
    switchByCode.set(sw.code, sw);
  }
  let cursor = null;
  const periodReadings = [];
  do {
    const page = await client.query(anyApi.readings.listByPeriodPage, {
      year, month, paginationOpts: { cursor, numItems: 50 },
    });
    periodReadings.push(...page.page);
    cursor = page.continueCursor;
    if (page.isDone) break;
  } while (true);

  const nextDate = new Date(year, month, 1);
  const nextYear = nextDate.getFullYear();
  const nextMonth = nextDate.getMonth() + 1;
  cursor = null;
  const nextPeriodReadings = [];
  do {
    const page = await client.query(anyApi.readings.listByPeriodPage, {
      year: nextYear, month: nextMonth, paginationOpts: { cursor, numItems: 50 },
    });
    nextPeriodReadings.push(...page.page);
    cursor = page.continueCursor;
    if (page.isDone) break;
  } while (true);

  const pending = [];
  const chainMismatches = [];
  for (const row of rows) {
    const sw = switchByCode.get(row.code);
    if (!sw) throw new Error(`Switch ${row.code} not found in tenant`);
    if (sw.status !== "active" || sw.billingMode !== "consumption") throw new Error(`Switch ${row.code} is not an active consumption switch`);
    row.switchId = sw._id;
    const nextReading = nextPeriodReadings.find((reading) => reading.switchId === sw._id);
    if (nextReading && row.currValue > nextReading.currValue) {
      chainMismatches.push({ code: row.code, sourceValue: row.currValue, nextPeriod: `${nextMonth}/${nextYear}`, nextValue: nextReading.currValue });
    }
    const matches = periodReadings.filter((reading) => reading.switchId === sw._id);
    if (matches.length > 1) throw new Error(`Duplicate ${month}/${year} readings exist for ${row.code}`);
    if (matches.length) {
      if (matches[0].currValue !== row.currValue) throw new Error(`Existing ${month}/${year} reading conflicts with CSV for ${row.code}`);
    } else pending.push(row);
  }
  if (chainMismatches.length) throw new Error(`Meter sequence conflicts: ${chainMismatches.map((row) => `${row.code} ${valueColumn}=${row.sourceValue}, ${row.nextPeriod}=${row.nextValue}`).join("; ")}`);
  console.log(JSON.stringify({ deployment: process.env.VITE_CONVEX_URL, tenant: tenant.name, tenantId: tenant._id, period: `${year}-${String(month).padStart(2, "0")}`, sourceColumn: valueColumn, csvRows: rows.length, existing: rows.length - pending.length, toCreate: pending.length, adjustedDuplicateCodes: adjustments, nextPeriodReadings: nextPeriodReadings.length, apply: values.apply }));
  if (values.apply) {
    for (const row of pending) {
      await client.mutation(anyApi.readings.record, { switchId: row.switchId, year, month, currValue: row.currValue });
      created++;
      if (created % 50 === 0 || created === pending.length) console.log(`Created ${created}/${pending.length}`);
    }
    cursor = null;
    const after = [];
    do {
      const page = await client.query(anyApi.readings.listByPeriodPage, {
        year, month, paginationOpts: { cursor, numItems: 50 },
      });
      after.push(...page.page);
      cursor = page.continueCursor;
      if (page.isDone) break;
    } while (true);
    for (const row of rows) {
      if (!after.some((reading) => reading.switchId === row.switchId && reading.currValue === row.currValue)) {
        throw new Error(`Verification failed for ${row.code}`);
      }
    }
    console.log(`Verified all ${rows.length} readings for ${year}-${String(month).padStart(2, "0")}`);
  }
} catch (error) {
  console.error(`Stopped after ${created} confirmed readings. ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.action(anyApi.auth.signOut, {}).catch(() => {});
}
