# Architecture overview

## Confirmed implementation

Volta has a Vite/React 19/TypeScript strict frontend and a Convex 1.x backend. React Router defines the web routes; Convex provides persisted data, reactive queries/mutations, actions, file storage, and scheduled work. Tailwind 4, Radix/shadcn-style primitives, Lucide, Sonner, Vitest, and Playwright are present. `mobile/` is a separate Expo/React Native client.

The web route declarations are in `src/main.tsx`; domain handlers and validators are in `src/convex/`; shared page/UI code is under `src/pages/`, `src/components/`, and `src/lib/`. Generated Convex interfaces live in `src/convex/_generated` and must not be hand-edited.

## External systems confirmed in source

- Convex Auth (phone/password) and Convex storage.
- Google Gemini and OpenAI-compatible requests for AI analysis/meter OCR. Credentials are selected from tenant settings or server environment; keep secret values server-side.
- WhatsApp Cloud API requests to `graph.facebook.com`.
- Render deployment scripts/configuration exist. Their presence does not mean deployment was performed.
- No payment gateway SDK/webhook integration was found during this audit pass. Payments are application records; investigate before asserting automated settlement support.

## Audit boundary

This inventory is source-led and incremental, not an exhaustive verification of all handlers, integrations, or production configuration. See `../quality/audit-findings.md` and `../quality/remediation-plan.md` for known gaps.
