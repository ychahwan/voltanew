import assert from "node:assert/strict";
import { createPrivateKey, createPublicKey } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { hasSinglePageRewrite, resolveDeploymentConfig } from "./deploy-render-config.mjs";

const scriptPath = fileURLToPath(new URL("./deploy-render.mjs", import.meta.url));
const authKeyGeneratorPath = fileURLToPath(new URL("./generate-auth-keys.mjs", import.meta.url));
const validEnv = {
  RENDER_API_KEY: "render-key",
  RENDER_DEV_SERVICE_ID: "srv-dev",
  RENDER_PROD_SERVICE_ID: "srv-prod",
  VITE_CONVEX_URL: "https://example.convex.cloud",
  VITE_CONVEX_SITE_URL: "https://example.convex.site",
};

test("deployment configuration resolves both targets without mutating services", () => {
  assert.deepEqual(resolveDeploymentConfig("dev", validEnv), {
    target: "dev",
    appEnvironment: "dev",
    serviceId: "srv-dev",
    convexUrl: "https://example.convex.cloud",
    convexSiteUrl: "https://example.convex.site",
    renderApiKey: "render-key",
  });
  assert.equal(resolveDeploymentConfig("prod", validEnv).appEnvironment, "prod");
  assert.equal(resolveDeploymentConfig("prod", validEnv).serviceId, "srv-prod");
});

test("SPA fallback detection recognizes Render route responses and avoids duplicate rules", () => {
  assert.equal(hasSinglePageRewrite([]), false);
  assert.equal(hasSinglePageRewrite([
    { route: { type: "rewrite", source: "/*", destination: "/index.html" } },
  ]), true);
  assert.equal(hasSinglePageRewrite([
    { type: "rewrite", source: "/*", destination: "/index.html" },
  ]), true);
  assert.equal(hasSinglePageRewrite([
    { route: { type: "redirect", source: "/*", destination: "/index.html" } },
  ]), false);
});

test("deployment configuration rejects every missing required value before execution", () => {
  for (const key of [
    "RENDER_API_KEY",
    "RENDER_PROD_SERVICE_ID",
    "VITE_CONVEX_URL",
    "VITE_CONVEX_SITE_URL",
  ]) {
    assert.throws(
      () => resolveDeploymentConfig("prod", { ...validEnv, [key]: "" }),
      new RegExp(key),
    );
  }
  assert.throws(() => resolveDeploymentConfig("preview", validEnv), /Usage/);
});

test("deployment URLs must be valid HTTPS URLs", () => {
  assert.throws(
    () => resolveDeploymentConfig("prod", { ...validEnv, VITE_CONVEX_URL: "http://example.convex.cloud" }),
    /VITE_CONVEX_URL must be a valid HTTPS URL/,
  );
  assert.throws(
    () => resolveDeploymentConfig("prod", { ...validEnv, VITE_CONVEX_SITE_URL: "not a url" }),
    /VITE_CONVEX_SITE_URL must be a valid HTTPS URL/,
  );
});

test("preflight CLI validates configuration without contacting Render", () => {
  const valid = spawnSync(process.execPath, [scriptPath, "preflight", "prod"], {
    encoding: "utf8",
    timeout: 2_000,
    env: { PATH: process.env.PATH, ...validEnv },
  });
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /prod deployment configuration is valid/);

  const missing = spawnSync(process.execPath, [scriptPath, "preflight", "prod"], {
    encoding: "utf8",
    timeout: 2_000,
    env: { PATH: process.env.PATH, ...validEnv, RENDER_PROD_SERVICE_ID: "" },
  });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /RENDER_PROD_SERVICE_ID is required/);
});

test("npm deploy commands run preflight before Convex deployment", () => {
  const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const [scriptName, target, convexCommand, envFile] of [
    ["deploy:render:dev", "dev", "convex dev", ".env.local"],
    ["deploy:render:prod", "prod", "convex deploy", ".env.render"],
  ]) {
    const command = packageJson.scripts[scriptName];
    assert.ok(command.indexOf(`preflight ${target}`) >= 0);
    assert.ok(command.indexOf(`preflight ${target}`) < command.indexOf(convexCommand));
    assert.ok(command.includes(`--env-file ${envFile}`));
  }
  assert.match(packageJson.scripts["convex:deploy:coolify"], /--env-file \.env\.coolify/);
  assert.match(packageJson.scripts["build:coolify"], /--mode coolify/);
  assert.match(packageJson.scripts["auth:generate-keys"], /generate-auth-keys\.mjs/);
});

test("auth key generator prints a matching RSA private key and JWKS", () => {
  const generated = spawnSync(process.execPath, [authKeyGeneratorPath], {
    encoding: "utf8",
    timeout: 15_000,
  });
  assert.equal(generated.status, 0, generated.stderr);

  const lines = generated.stdout.split(/\r?\n/);
  const privateLine = lines.find((line) => line.startsWith("JWT_PRIVATE_KEY="));
  const jwksLine = lines.find((line) => line.startsWith("JWKS="));
  assert.ok(privateLine, "JWT_PRIVATE_KEY output is missing");
  assert.ok(jwksLine, "JWKS output is missing");
  const privateKey = JSON.parse(privateLine.slice("JWT_PRIVATE_KEY=".length));
  const jwks = JSON.parse(JSON.parse(jwksLine.slice("JWKS=".length)));
  const match = privateKey.match(
    /^(-----BEGIN PRIVATE KEY-----) ([A-Za-z0-9+/= ]+) (-----END PRIVATE KEY-----)$/,
  );
  assert.ok(match, "private key must be single-line PKCS8 PEM");
  assert.equal(jwks.keys?.length, 1);
  assert.equal(jwks.keys[0].kty, "RSA");

  const pem = `${match[1]}\n${match[2].replaceAll(" ", "\n")}\n${match[3]}\n`;
  const derived = createPublicKey(createPrivateKey(pem)).export({ format: "jwk" });
  assert.equal(derived.n, jwks.keys[0].n);
  assert.equal(derived.e, jwks.keys[0].e);
});
