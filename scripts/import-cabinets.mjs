import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { parse } from "csv-parse/sync";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";

const { values } = parseArgs({ options: {
  tenant: { type: "string" }, file: { type: "string", default: "csv/cabinets.csv" },
  apply: { type: "boolean", default: false },
}});
if (!values.tenant) throw new Error("--tenant is required");
const rows = parse(readFileSync(values.file), { columns: true, bom: true, skip_empty_lines: true });
const codes = new Set();
for (const row of rows) {
  if (Object.keys(row).sort().join(",") !== "code,kind,location,name") throw new Error("Expected name,code,kind,location columns");
  for (const key of Object.keys(row)) row[key] = row[key].trim();
  row.code = row.code.toUpperCase();
  if (!row.code || !row.name || !row.location || !["tv", "electricity"].includes(row.kind)) throw new Error("Invalid cabinet row");
  if (codes.has(row.code)) throw new Error("Duplicate CSV cabinet code " + row.code);
  codes.add(row.code);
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
  if (user.tenantId !== values.tenant) {
    throw new Error("Signed-in account is not operating in the requested tenant. Select that workspace in the app before importing.");
  }
  const tenant = user.role === "platform_admin"
    ? await client.query(anyApi.tenants.getForPlatform, { tenantId: values.tenant })
    : await client.query(anyApi.tenants.myTenant, {});
  if (!tenant || tenant._id !== values.tenant) throw new Error("Tenant could not be verified");
  const existing = await client.query(anyApi.cabinets.list, {});
  const pending = [];
  for (const row of rows) {
    const matches = existing.filter((cabinet) => cabinet.code === row.code);
    if (matches.length > 1) throw new Error("Duplicate existing code " + row.code);
    if (matches.length) {
      if (["name", "location", "kind"].some((key) => matches[0][key] !== row[key])) throw new Error("Existing cabinet conflicts with CSV code " + row.code);
    } else pending.push(row);
  }
  console.log(JSON.stringify({ deployment: process.env.VITE_CONVEX_URL, tenant: tenant.name, tenantId: tenant._id, csvRows: rows.length, existing: rows.length - pending.length, toCreate: pending.length, apply: values.apply }));
  if (values.apply) {
    for (const row of pending) {
      await client.mutation(anyApi.cabinets.create, row);
      created++;
      console.log("Created code " + row.code);
    }
    const after = await client.query(anyApi.cabinets.list, {});
    for (const row of rows) {
      if (!after.some((cabinet) => cabinet.code === row.code && ["name", "location", "kind"].every((key) => cabinet[key] === row[key]))) throw new Error("Verification failed for " + row.code);
    }
    console.log("Verified all " + rows.length + " CSV cabinets");
  }
} catch (error) {
  console.error("Stopped after " + created + " confirmed creations. " + error.message);
  process.exitCode = 1;
} finally {
  await client.action(anyApi.auth.signOut, {}).catch(() => {});
}
