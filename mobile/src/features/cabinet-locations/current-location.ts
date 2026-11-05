export type CabinetCoordinates = {
  gpsLat: number;
  gpsLng: number;
  accuracy: number | null;
};

export class LocationPermissionDeniedError extends Error {
  readonly canAskAgain: boolean;

  constructor(canAskAgain: boolean) {
    super("Location permission was denied");
    this.name = "LocationPermissionDeniedError";
    this.canAskAgain = canAskAgain;
  }
}

type PermissionResponse = { granted: boolean; canAskAgain: boolean };
type DevicePosition = {
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number | null;
  };
};

/** Ask for foreground-only permission, then read and validate one device fix. */
export async function readCurrentCabinetLocation(options: {
  requestForegroundPermission: () => Promise<PermissionResponse>;
  readPosition: () => Promise<DevicePosition>;
}): Promise<CabinetCoordinates> {
  const permission = await options.requestForegroundPermission();
  if (!permission.granted) {
    throw new LocationPermissionDeniedError(permission.canAskAgain);
  }

  const { latitude, longitude, accuracy } = (await options.readPosition()).coords;
  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error("Device returned an invalid location");
  }

  return { gpsLat: latitude, gpsLng: longitude, accuracy };
}
