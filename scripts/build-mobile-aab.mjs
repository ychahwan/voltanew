import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const environment = process.argv[2];
if (environment !== "dev" && environment !== "prod") {
  throw new Error("Usage: node scripts/build-mobile-aab.mjs <dev|prod>");
}

const root = process.cwd();
const mobile = resolve(root, "mobile");
const sourceEnv = resolve(mobile, `.env.${environment}`);
const activeEnv = resolve(mobile, ".env");
const output = resolve(root, "artifacts", `volta-${environment}.aab`);
const originalEnv = await readFile(activeEnv);

try {
  await copyFile(sourceEnv, activeEnv);
  // Ensure Metro embeds the selected Convex/HTTP environment in this bundle.
  await rm(resolve(mobile, "android/app/build/generated/assets/react"), {
    recursive: true,
    force: true,
  });
  await rm(resolve(mobile, "android/app/build/intermediates/assets/release/mergeReleaseAssets"), {
    recursive: true,
    force: true,
  });
  const result = spawnSync("./gradlew", ["bundleRelease"], {
    cwd: resolve(mobile, "android"),
    env: { ...process.env, NODE_ENV: "production" },
    stdio: "inherit",
  });
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  else {
    await mkdir(resolve(root, "artifacts"), { recursive: true });
    await copyFile(resolve(mobile, "android/app/build/outputs/bundle/release/app-release.aab"), output);
    console.log(`Android App Bundle created: ${output}`);
  }
} finally {
  await writeFile(activeEnv, originalEnv);
}
