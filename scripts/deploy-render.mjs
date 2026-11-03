import { hasSinglePageRewrite, resolveDeploymentConfig } from "./deploy-render-config.mjs";

async function main() {
  const command = process.argv[2];
  const isPreflight = command === "preflight";
  const target = isPreflight ? process.argv[3] : command;
  const config = resolveDeploymentConfig(target);

  if (isPreflight) {
    console.log(`Render ${target} deployment configuration is valid`);
    return;
  }

  const api = `https://api.render.com/v1/services/${config.serviceId}`;
  const headers = {
    Authorization: `Bearer ${config.renderApiKey}`,
    "Content-Type": "application/json",
  };

  async function request(url, options = {}) {
    const response = await fetch(url, { ...options, headers });
    if (!response.ok) throw new Error(`Render API ${response.status}: ${await response.text()}`);
    const body = await response.text();
    return body ? JSON.parse(body) : null;
  }

  await request(api, {
    method: "PATCH",
    body: JSON.stringify({ serviceDetails: { buildCommand: "pnpm run build", publishPath: "dist" } }),
  });

  const routes = await request(`${api}/routes`);
  if (!hasSinglePageRewrite(routes)) {
    await request(`${api}/routes`, {
      method: "POST",
      body: JSON.stringify({ type: "rewrite", source: "/*", destination: "/index.html" }),
    });
    console.log(`Render ${target} SPA refresh rewrite configured`);
  }

  for (const [name, value] of [
    ["VITE_APP_ENV", config.appEnvironment],
    ["VITE_CONVEX_URL", config.convexUrl],
    ["VITE_CONVEX_SITE_URL", config.convexSiteUrl],
  ]) {
    await request(`${api}/env-vars/${name}`, { method: "PUT", body: JSON.stringify({ value }) });
  }

  const deployment = await request(`${api}/deploys`, {
    method: "POST",
    body: JSON.stringify({ clearCache: "do_not_clear" }),
  });
  console.log(
    deployment?.id
      ? `Render ${target} deploy started: ${deployment.id}`
      : `Render ${target} deploy started`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Render deployment failed");
  process.exitCode = 1;
});
