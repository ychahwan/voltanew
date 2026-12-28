import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { parse } from "csv-parse/sync";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";

const { values } = parseArgs({ options: {
  tenant: { type: "string" }, file: { type: "string", default: "csv/clients.csv" },
  apply: { type: "boolean", default: false },
}});
if (!values.tenant) throw new Error("--tenant is required");
const csvRows = parse(readFileSync(values.file), { columns: true, bom: true, skip_empty_lines: true });
if (Object.keys(csvRows[0] ?? {}).sort().join(",") !== "Address,Code,Family,Name,Phone") {
  throw new Error("Expected Phone,Name,Family,Code,Address columns");
}
const rows = csvRows.map((row, index) => {
  const client = {
    phone: row.Phone.trim(),
    name: row.Name.trim(),
    family: row.Family.trim(),
    address: row.Address.trim(),
  };
  if (!client.name || !client.address) throw new Error(`Missing name or address on CSV row ${index + 2}`);
  if (!/^\+\d{7,15}$/.test(client.phone)) throw new Error(`Invalid phone on CSV row ${index + 2}`);
  return client;
});
const profileKey = (client) => [client.phone, client.name, client.family, client.address].join("\0");
const keys = new Set();
for (const row of rows) {
  const key = profileKey(row);
  if (keys.has(key)) throw new Error(`Duplicate client profile in CSV: ${row.name}`);
  keys.add(key);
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

  const existing = await client.query(anyApi.clients.list, {});
  const pending = rows.filter((row) => {
    const matches = existing.filter((item) => profileKey(item) === profileKey(row));
    if (matches.length > 1) throw new Error(`Duplicate existing client profile: ${row.name}`);
    return matches.length === 0;
  });
  console.log(JSON.stringify({ deployment: process.env.VITE_CONVEX_URL, tenant: tenant.name, tenantId: tenant._id, csvRows: rows.length, existing: rows.length - pending.length, toCreate: pending.length, ignoredColumn: "Code", apply: values.apply }));
  if (values.apply) {
    for (const row of pending) {
      await client.mutation(anyApi.clients.create, {
        name: row.name,
        family: row.family || undefined,
        address: row.address,
        phone: row.phone,
      });
      created++;
      if (created % 50 === 0 || created === pending.length) console.log(`Created ${created}/${pending.length}`);
    }
    const after = await client.query(anyApi.clients.list, {});
    for (const row of rows) {
      if (!after.some((item) => profileKey(item) === profileKey(row))) throw new Error(`Verification failed for ${row.name} at ${row.address}`);
    }
    console.log(`Verified all ${rows.length} CSV clients`);
  }
} catch (error) {
  console.error(`Stopped after ${created} confirmed creations. ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.action(anyApi.auth.signOut, {}).catch(() => {});
}
