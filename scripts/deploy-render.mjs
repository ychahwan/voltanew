const target = process.argv[2];

const targets = {
  dev: {
    serviceId: process.env.RENDER_DEV_SERVICE_ID,
    convexUrl: process.env.VITE_CONVEX_URL,
    convexSiteUrl: process.env.VITE_CONVEX_SITE_URL,
  },
  prod: {
    serviceId: process.env.RENDER_PROD_SERVICE_ID,
    convexUrl: process.env.VITE_CONVEX_URL,
    convexSiteUrl: process.env.VITE_CONVEX_SITE_URL,
  },
};

const config = targets[target];
if (!config) throw new Error("Usage: node scripts/deploy-render.mjs <dev|prod>");
if (!process.env.RENDER_API_KEY) throw new Error("RENDER_API_KEY is required");
if (!config.serviceId) throw new Error(`Missing Render service ID for ${target}`);

const api = `https://api.render.com/v1/services/${config.serviceId}`;
const headers = {
  Authorization: `Bearer ${process.env.RENDER_API_KEY}`,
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

for (const [name, value] of [["VITE_CONVEX_URL", config.convexUrl], ["VITE_CONVEX_SITE_URL", config.convexSiteUrl]]) {
  if (!value) throw new Error(`${name} is required`);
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
