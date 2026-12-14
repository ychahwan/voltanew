import { describe, expect, it } from "vitest";
import { getMobileAndroidDownload } from "./mobile-download";

describe("getMobileAndroidDownload", () => {
  it("points dev Settings at the development APK", () => {
    expect(getMobileAndroidDownload("dev")).toMatchObject({
      href: expect.stringMatching(/\/apk$/),
      filename: "volta-dev.apk",
      labelKey: "Download Android app (dev)",
    });
  });

  it("points production Settings at the production APK", () => {
    expect(getMobileAndroidDownload("prod")).toMatchObject({
      href: expect.stringMatching(/\/apk$/),
      filename: "volta-prod.apk",
      labelKey: "Download Android app (production)",
    });
  });

  it("fails closed when the deployment environment is missing or unknown", () => {
    expect(getMobileAndroidDownload("")).toBeNull();
    expect(getMobileAndroidDownload("staging")).toBeNull();
  });
});
