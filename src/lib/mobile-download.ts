export type MobileAppEnvironment = "dev" | "prod";

export interface MobileAndroidDownload {
  href: string;
  filename: string;
  descriptionKey: string;
  labelKey: string;
}

const MOBILE_ANDROID_DOWNLOADS: Record<MobileAppEnvironment, MobileAndroidDownload> = {
  dev: {
    href: "/assets/volta-dev.apk",
    filename: "volta-dev.apk",
    descriptionKey: "Android development build connected to the Volta development environment.",
    labelKey: "Download Android app (dev)",
  },
  prod: {
    href: "/assets/volta-prod.apk",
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
