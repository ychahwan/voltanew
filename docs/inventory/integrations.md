# Integrations

- Convex Auth and database/storage: implemented and used throughout.
- Gemini/OpenAI-compatible provider requests: implemented in AI meter reading and Analyst paths; tenant/provider configuration is in settings. Never expose API keys or send unscoped tenant data.
- Convex recurring jobs: AI meter processing is registered in `src/convex/crons.ts` at one-minute intervals. Its dev heartbeat was stale during the 2026-10-24 audit; the source registration fix has not been deployed or observed running. WhatsApp pending-message retry exists as an internal action but is not registered as a recurring job.
- WhatsApp Cloud API: source sends requests to Graph API in `src/convex/whatsapp.ts`; verify webhook/signature behavior separately before changes.
- Render scripts/config: `scripts/deploy-render.mjs` injects each service's `VITE_APP_ENV` and Convex URLs before building, and reconciles the `/*` → `/index.html` SPA rewrite required for React Router refreshes. Settings uses the target environment to link its matching Android APK. Deployment status is recorded separately from source configuration.
- Payment gateway: none identified in package dependencies or searched backend paths during this pass. This does not prove no external operational integration exists outside the repository.
- Maps, device control, SMS/email, spreadsheet import/export: inspect actual page/functions before claiming a specific provider or control capability.
