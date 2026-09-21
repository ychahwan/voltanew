import { describe, expect, it } from "vitest";
import { DEV_ANDROID_APK_URL } from "./mobile-download";

describe("DEV_ANDROID_APK_URL", () => {
  it("points settings at the static development APK", () => {
    expect(DEV_ANDROID_APK_URL).toBe("/assets/volta-dev.apk");
  });
});
