const TARGETS = {
  dev: {
    serviceIdKey: "RENDER_DEV_SERVICE_ID",
  },
  prod: {
    serviceIdKey: "RENDER_PROD_SERVICE_ID",
  },
};

function required(env, key) {
  const value = env[key]?.trim();
  if (!value) throw new Error(`${key} is required`);
  return value;
}

function requiredHttpsUrl(env, key) {
  const value = required(env, key);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${key} must be a valid HTTPS URL`);
  }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.hash) {
    throw new Error(`${key} must be a valid HTTPS URL`);
  }
  return value;
}

/** Resolve and validate every setting before any Convex or Render operation. */
export function resolveDeploymentConfig(target, env = process.env) {
  if (!Object.hasOwn(TARGETS, target)) {
    throw new Error("Usage: deploy-render.mjs <dev|prod> or preflight <dev|prod>");
  }
  const keys = TARGETS[target];
  return {
    target,
    appEnvironment: target,
    serviceId: required(env, keys.serviceIdKey),
    convexUrl: requiredHttpsUrl(env, "VITE_CONVEX_URL"),
    convexSiteUrl: requiredHttpsUrl(env, "VITE_CONVEX_SITE_URL"),
    renderApiKey: required(env, "RENDER_API_KEY"),
  };
}

/** Render wraps route rows as `{ route: ... }`; accept both wrapped and raw forms. */
export function hasSinglePageRewrite(routes) {
  return routes.some(({ route, ...rest }) => {
    const rule = route ?? rest;
    return rule.type === "rewrite" && rule.source === "/*" && rule.destination === "/index.html";
  });
}
