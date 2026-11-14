import assert from "node:assert/strict";
import test from "node:test";
import { cabinetManualReadingRoute, cabinetMeterPhotoRoute } from "./navigation.ts";

test("opens meter photo capture for the cabinet whose GPS was just edited", () => {
  assert.deepEqual(cabinetMeterPhotoRoute("cabinet-123"), {
    pathname: "./meter-scan",
    params: { cabinetId: "cabinet-123" },
  });
});

test("opens manual reading entry for the selected cabinet without a photo", () => {
  assert.deepEqual(cabinetManualReadingRoute("cabinet-123"), {
    pathname: "./manual-reading",
    params: { cabinetId: "cabinet-123" },
  });
});
