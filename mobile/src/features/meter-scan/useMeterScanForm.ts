import { useCallback, useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { useAuthToken } from "@convex-dev/auth/react";
import * as ImagePicker from "expo-image-picker";
import { useCameraPermissions } from "expo-camera";
import { api, type Id } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { prepareMeterImage, uploadMeterPhoto } from "@/lib/upload";

export interface ScanPhoto {
  uri: string;
  bytes: number;
  mimeType: string;
}

/**
 * All local state for the meter scan flow. The capture → compress → upload
 * pipeline is unchanged (`lib/upload.ts`); this hook only owns the form
 * around it so the screen can stay declarative.
 */
export function useMeterScanForm(initialCabinetId?: Id<"cabinets">) {
  const accessToken = useAuthToken();
  const [permission, requestPermission] = useCameraPermissions();

  const [photo, setPhoto] = useState<ScanPhoto | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [cabinetId, setCabinetId] = useState<Id<"cabinets"> | null>(initialCabinetId ?? null);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const year = useMemo(() => new Date().getFullYear(), []);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Empty query + selectedId returns just the selected cabinet (server rule).
  const selectedRows = useQuery(api.cabinets.searchOptions, {
    kind: "electricity",
    q: "",
    selectedId: cabinetId ?? undefined,
  });
  const selectedCabinet = useMemo(
    () => (selectedRows ?? []).find((row) => row._id === cabinetId) ?? null,
    [cabinetId, selectedRows],
  );

  const uploads = useQuery(api.aiReading.listUploads, {});

  const adoptPhoto = useCallback(async (uri: string) => {
    setPreparing(true);
    setPhotoError(null);
    try {
      const prepared = await prepareMeterImage(uri);
      setPhoto({ uri: prepared.uri, bytes: prepared.bytes, mimeType: prepared.mimeType });
      setError(null);
    } catch (err) {
      setPhotoError(friendlyError(err));
    } finally {
      setPreparing(false);
    }
  }, []);

  const pickFromLibrary = useCallback(async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.8,
        exif: false, // strip GPS metadata — privacy on shared devices
      });
      if (!result.canceled && result.assets[0]) {
        await adoptPhoto(result.assets[0].uri);
      }
    } catch (err) {
      setPhotoError(friendlyError(err));
    }
  }, [adoptPhoto]);

  const clearPhoto = useCallback(() => {
    setPhoto(null);
    setPhotoError(null);
    setError(null);
  }, []);

  const submit = useCallback(async () => {
    if (!photo || !cabinetId || busy) return false;
    setBusy(true);
    setError(null);
    try {
      await uploadMeterPhoto(
        photo.uri,
        photo.mimeType,
        { cabinetId, year, month },
        accessToken,
      );
      // Keep the month: field operators usually continue scanning the same
      // billing period.
      setPhoto(null);
      setCabinetId(null);
      return true;
    } catch (err) {
      setError(friendlyError(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, [accessToken, busy, cabinetId, month, photo, year]);

  const permissionState: "unknown" | "granted" | "denied" =
    !permission ? "unknown" : permission.granted ? "granted" : "denied";

  return {
    photo,
    preparing,
    photoError,
    pickFromLibrary,
    adoptPhoto,
    clearPhoto,
    cabinetId,
    setCabinetId,
    selectedCabinet,
    month,
    setMonth,
    year,
    busy,
    error,
    submit,
    uploads,
    permissionState,
    requestPermission,
    canSubmit: Boolean(photo) && Boolean(cabinetId) && !busy,
  };
}
