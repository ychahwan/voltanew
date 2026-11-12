import assert from "node:assert/strict";
import test from "node:test";
import { cabinetMeterPhotoRoute } from "./navigation.ts";

test("opens meter photo capture for the cabinet whose GPS was just edited", () => {
  assert.deepEqual(cabinetMeterPhotoRoute("cabinet-123"), {
    pathname: "./meter-scan",
    params: { cabinetId: "cabinet-123" },
  });
});
