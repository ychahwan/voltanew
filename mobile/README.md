# Volta Mobile (Expo)

Field companion app for the Voltane dashboard. Connects to the **same Convex
backend** as the web app — same data, same accounts, same roles. No backend
changes were required.

## Roles → screens

| Role | Tabs |
|---|---|
| Field operator | Tasks, Meter scan |
| Collector | Collect, Search, Tasks |
| Tenant admin | Home, Search, Approvals, Tasks, Meter scan |
| Office operator | Tasks |
| Customer | My bills |
| Platform admin | Web only; mobile access blocked |

The source of truth is `src/lib/roles.ts`. Hidden/unsupported deep links
redirect to the role's landing screen. Backend handlers independently
enforce data permissions.

All permissions are enforced **server-side** by the existing Convex functions;
the app only renders what each role is allowed to do.

## Run

```bash
cd mobile
bun install
bunx expo start          # scan QR with Expo Go (dev)
```

`.env` holds `EXPO_PUBLIC_CONVEX_URL` (points at the shared deployment).

Typecheck: `bunx tsc --noEmit` · Production bundle check:
`bunx expo export --platform android`

## Native builds (TestFlight / Play)

```bash
bunx eas build --platform android --profile preview   # APK for field testing
bunx eas build --platform ios                          # TestFlight
```

Requires an Expo account + `eas login`. Configure bundle ids in `app.json`
(currently `com.volta.mobile`).

## Security model

- **Tokens** live in the device Keychain / Keystore (`expo-secure-store`,
  `WHEN_UNLOCKED_THIS_DEVICE_ONLY`) — never in plain AsyncStorage.
- **Login** uses the existing `phonepassword` provider; the server rate-limits
  failed attempts and returns generic errors (no user enumeration).
- **Uploads**: photos are compressed on-device, uploaded straight to Convex
  storage over a short-lived authenticated URL, then registered via
  `aiReading.createUpload` which re-validates role + tenant server-side.
  EXIF/GPS metadata is stripped on capture/pick.
- **Offline**: reads are cached by the Convex client; writes require
  connectivity (uploads made on weak signal fail loudly and can be retried —
  no silent data loss).

## Architecture notes

- `src/lib/api.ts` re-exports only **generated** Convex bindings + type-only
  imports. Never import backend values from `../src/convex/*` — server modules
  pull Node-only dependencies that cannot run in the mobile bundle.
- `metro.config.js` adds the repo root to Metro's watched folders so the
  generated `src/convex/_generated/*` resolve from the mobile app.
- After changing anything in `src/convex/`, run `npx convex codegen` at the
  repo root so the mobile app sees updated types.
