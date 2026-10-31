/**
 * Central runtime configuration for the mobile app.
 *
 * The ONLY env value the app needs is EXPO_PUBLIC_CONVEX_URL — the same Convex
 * deployment the web dashboard talks to. Everything else (roles, permissions,
 * tenant scoping) is enforced server-side.
 */

function requireConvexUrl(): string {
  const raw = process.env.EXPO_PUBLIC_CONVEX_URL;
  if (!raw || !raw.trim()) {
    throw new Error(
      "EXPO_PUBLIC_CONVEX_URL is not set. Create mobile/.env with EXPO_PUBLIC_CONVEX_URL=<your convex cloud url>",
    );
  }
  // Defensive: the Convex client requires an https(s) URL. Prevents
  // accidentally pointing the app at a local backend in a prod build.
  const url = raw.trim();
  let isConvexDeploymentUrl = false;
  try {
    const parsed = new URL(url);
    isConvexDeploymentUrl =
      parsed.protocol === "https:" &&
      (parsed.hostname.endsWith(".convex.cloud") || parsed.hostname.endsWith(".convex.site"));
  } catch {
    isConvexDeploymentUrl = false;
  }

  if (!isConvexDeploymentUrl && !__DEV__) {
    throw new Error(
      "EXPO_PUBLIC_CONVEX_URL must be an https://*.convex.cloud or *.convex.site URL in production builds",
    );
  }
  return url;
}

export const CONVEX_URL = requireConvexUrl();

/** Convex HTTP actions use the deployment's .convex.site hostname. */
export function convexSiteUrl(): string {
  const endpoint = new URL(CONVEX_URL);
  if (endpoint.hostname.endsWith(".convex.cloud")) {
    endpoint.hostname = endpoint.hostname.replace(/\.convex\.cloud$/, ".convex.site");
  } else if (endpoint.hostname.endsWith(".convex.site")) {
    // Already the HTTP-action origin.
  } else if (
    __DEV__ &&
    (endpoint.hostname === "localhost" || endpoint.hostname === "127.0.0.1") &&
    endpoint.port === "3210"
  ) {
    endpoint.port = "3211";
  } else {
    throw new Error("EXPO_PUBLIC_CONVEX_URL does not identify a Convex HTTP-action host");
  }
  return endpoint.origin;
}
