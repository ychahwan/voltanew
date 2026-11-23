import { describe, expect, it, vi } from "vitest";
import {
  LocationPermissionDeniedError,
  readCurrentCabinetLocation,
} from "../../mobile/src/features/cabinet-locations/current-location";

describe("readCurrentCabinetLocation", () => {
  it("requests foreground permission before reading a precise position", async () => {
    const requestForegroundPermission = vi.fn(async () => ({
      granted: true,
      canAskAgain: true,
    }));
    const readPosition = vi.fn(async () => ({
      coords: { latitude: 33.8938, longitude: 35.5018, accuracy: 7.4 },
    }));

    await expect(
      readCurrentCabinetLocation({ requestForegroundPermission, readPosition }),
    ).resolves.toEqual({ gpsLat: 33.8938, gpsLng: 35.5018, accuracy: 7.4 });
    expect(requestForegroundPermission).toHaveBeenCalledOnce();
    expect(readPosition).toHaveBeenCalledOnce();
  });

  it("does not read coordinates when foreground permission is denied", async () => {
    const requestForegroundPermission = vi.fn(async () => ({
      granted: false,
      canAskAgain: false,
    }));
    const readPosition = vi.fn();

    await expect(
      readCurrentCabinetLocation({ requestForegroundPermission, readPosition }),
    ).rejects.toMatchObject<Partial<LocationPermissionDeniedError>>({
      canAskAgain: false,
    });
    expect(readPosition).not.toHaveBeenCalled();
  });

  it("rejects invalid device coordinates instead of offering them for save", async () => {
    await expect(readCurrentCabinetLocation({
      requestForegroundPermission: async () => ({ granted: true, canAskAgain: true }),
      readPosition: async () => ({
        coords: { latitude: 95, longitude: 35, accuracy: null },
      }),
    })).rejects.toThrow(/invalid location/i);
  });
});
