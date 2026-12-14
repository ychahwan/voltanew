export type MobileAppEnvironment = "dev" | "prod";

export interface MobileAndroidDownload {
  href: string;
  filename: string;
  descriptionKey: string;
  labelKey: string;
}

/** APKs are hosted in each deployment's Convex storage (never committed to git). */
function apkHref(): string {
  const site = (import.meta.env.VITE_CONVEX_SITE_URL as string | undefined)?.replace(/\/$/, "");
  return site ? `${site}/apk` : "/apk";
}

const MOBILE_ANDROID_DOWNLOADS: Record<MobileAppEnvironment, MobileAndroidDownload> = {
  dev: {
    href: apkHref(),
    filename: "volta-dev.apk",
    descriptionKey: "Android development build connected to the Volta development environment.",
    labelKey: "Download Android app (dev)",
  },
  prod: {
    href: apkHref(),
    filename: "volta-prod.apk",
    descriptionKey: "Android production build connected to the Volta production environment.",
    labelKey: "Download Android app (production)",
  },
};

/** Return no link for an unknown deployment environment rather than shipping dev by default. */
export function getMobileAndroidDownload(environment: string): MobileAndroidDownload | null {
  if (environment !== "dev" && environment !== "prod") return null;
  return MOBILE_ANDROID_DOWNLOADS[environment];
}
