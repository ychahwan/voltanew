# Volta

Volta is a web and mobile app for running a neighbourhood electricity and cable service. It manages customers, cabinets, switches, meter readings, bills, collections, expenses and tasks. One installation serves many companies (called **tenants**).

This guide has everything you need to run, change, release and look after the app.

**Contents**

1. [What is in the project](#1-what-is-in-the-project)
2. [Environments](#2-environments)
3. [First-time setup](#3-first-time-setup)
4. [Run the app on your computer](#4-run-the-app-on-your-computer)
5. [Daily checks before you save work](#5-daily-checks-before-you-save-work)
6. [Release the web app and backend](#6-release-the-web-app-and-backend)
7. [Build and publish the Android app (APK)](#7-build-and-publish-the-android-app-apk)
8. [Manage Convex (backend and data)](#8-manage-convex-backend-and-data)
9. [Secrets and settings](#9-secrets-and-settings)
10. [Move to a new Convex project](#10-move-to-a-new-convex-project)
11. [Troubleshooting](#11-troubleshooting)
12. [More documents](#12-more-documents)

---

## 1. What is in the project

| Part | Technology | Where |
| --- | --- | --- |
| Website | React, Vite, Tailwind | `src/` |
| Backend and database | Convex | `src/convex/` |
| Mobile app (Android) | Expo / React Native | `mobile/` |
| Website hosting | Render (static site) | `render.yaml`, `scripts/deploy-render.mjs` |
| Helper scripts | Node and bash | `scripts/` |
| Documents | Markdown | `docs/` |

Important rules:

- **Never edit** `src/convex/_generated`. Convex writes it for you.
- **Never commit** APK files, passwords or keys. APKs are ignored by git on purpose (they are over 100 MB).
- Every backend function must check who the user is, which tenant they belong to, and their role. Hiding a button is not security.

## 2. Environments

There are two separate environments. They have different data.

| | Dev | Prod |
| --- | --- | --- |
| Purpose | Testing | Real customers |
| Convex project | `outstanding-jellyfish-28` | `wandering-retriever-509` |
| Convex URL | `https://outstanding-jellyfish-28.convex.cloud` | `https://wandering-retriever-509.convex.cloud` |
| Convex site URL | `https://outstanding-jellyfish-28.convex.site` | `https://wandering-retriever-509.convex.site` |
| Website | `https://volta-dev.onrender.com` | `https://voltapp.onrender.com` |
| Settings file | `.env.local` | `.env.render` |
| Mobile settings | `mobile/.env.dev` | `mobile/.env.prod` |
| APK file | `artifacts/volta-dev.apk` | `artifacts/volta-prod.apk` |

Always check which environment you are touching before you run a command. **Prod changes real customer data.**

`.env.coolify` is a separate deployment target for Coolify. It does not replace `.env.render`; `deploy:render:prod` continues to use `.env.render`.

### Production web container

The Dockerfile pins the Node.js and NGINX base images by digest. Refresh those digests when applying base-image security updates.

Build from the repository root using the public endpoints for your target Convex deployment:

```bash
docker build \
  --build-arg VITE_CONVEX_URL=https://your-deployment.convex.cloud \
  --build-arg VITE_CONVEX_SITE_URL=https://your-deployment.convex.site \
  -t volta-web .
docker run --rm -p 127.0.0.1:8080:8080 volta-web
```

The image serves the React SPA on port `8080`. For Coolify, select the Dockerfile build pack, set the two public URLs as build arguments, and route HTTPS to container port `8080`. Vite embeds the URLs in the web bundle, so changing them requires rebuilding the image. Deploy the Convex functions separately and configure backend credentials in Convex. The container health check verifies that NGINX can serve the web app shell.

## 3. First-time setup

### 3.1 Install these tools

- **Node.js 20 or newer** and **pnpm** (`npm install -g pnpm`)
- **Git**
- For the Android app only:
  - **Android Studio** (it installs the Android SDK)
  - **Java 19** (Amazon Corretto 19)

### 3.2 Get the code and install packages

```bash
git clone https://github.com/ychahwan/voltanew.git
cd voltanew
pnpm install
```

### 3.3 Create the settings files

The two files below are **not in git**. Ask the current owner for them, or create them yourself with the values from the Convex and Render dashboards.

`.env.local` (dev):

```bash
VITE_CONVEX_URL=https://outstanding-jellyfish-28.convex.cloud
VITE_CONVEX_SITE_URL=https://outstanding-jellyfish-28.convex.site
CONVEX_DEPLOYMENT=dev:outstanding-jellyfish-28
CONVEX_DEPLOY_KEY=<dev deploy key from the Convex dashboard>
RENDER_API_KEY=<from the Render dashboard>
RENDER_DEV_SERVICE_ID=<Render dev site id>
```

`.env.render` (prod):

```bash
VITE_CONVEX_URL=https://wandering-retriever-509.convex.cloud
VITE_CONVEX_SITE_URL=https://wandering-retriever-509.convex.site
CONVEX_DEPLOYMENT=prod:wandering-retriever-509
CONVEX_DEPLOY_KEY=<prod deploy key from the Convex dashboard>
RENDER_API_KEY=<from the Render dashboard>
RENDER_PROD_SERVICE_ID=<Render prod site id>
```

`.env.coolify` (Coolify deployment):

```bash
VITE_CONVEX_URL=<Convex URL for this deployment>
VITE_CONVEX_SITE_URL=<Convex site URL for this deployment>
CONVEX_DEPLOYMENT=<deployment name and environment>
CONVEX_DEPLOY_KEY=<deploy key for this deployment>
```

Keep Render credentials out of `.env.coolify`. For a static Vite build in Coolify, use `pnpm build:coolify`. For a container deployment, follow the production web container instructions above.

Where to find the values:

- **Deploy key:** Convex dashboard, choose the project, then *Settings*, then *Deploy keys*.
- **Render API key:** Render dashboard, *Account settings*, then *API keys*.
- **Render service id:** the id in the Render site URL (it starts with `srv-`).

### 3.4 Mobile settings

These files are in git and hold only public URLs:

```
mobile/.env.dev   EXPO_PUBLIC_CONVEX_URL=https://outstanding-jellyfish-28.convex.cloud
mobile/.env.prod  EXPO_PUBLIC_CONVEX_URL=https://wandering-retriever-509.convex.cloud
```

## 4. Run the app on your computer

Local work uses the **dev** Convex project.

**Option A: one command (recommended)**

```bash
pnpm dev:local
```

This starts the website and keeps the dev backend in sync with your code. Open **http://127.0.0.1:5173** (Vite prints the exact address; it moves to the next port if 5173 is busy).

**Option B: two terminals**

```bash
# Terminal 1: backend. Pushes your functions to dev and watches for changes.
npx convex dev --env-file .env.local

# Terminal 2: website
pnpm dev
```

Sign in at `/auth`. If you need test data, use the demo commands:

```bash
pnpm demo:admin           # make sure the platform admin exists
pnpm demo:create          # add demo tenants, customers and bills (keeps existing data)
pnpm demo:reset:create    # DELETE all dev data, then add demo data
pnpm demo:purge           # DELETE all dev data
```

> Only run the `reset` and `purge` commands against **dev**. They delete data.

### Run the mobile app on a phone or emulator

```bash
cd mobile
pnpm install
pnpm start
```

Use an Android emulator or the Expo Go app. The app talks to the Convex URL in `mobile/.env` (copied from `.env.dev` or `.env.prod` when you build).

## 5. Daily checks before you save work

Run these from the project folder. All must pass.

```bash
pnpm typecheck     # finds type errors
pnpm lint          # finds code problems
pnpm test          # runs the automated tests
pnpm build         # makes sure the website builds
```

For the mobile app:

```bash
cd mobile
npx tsc --noEmit
```

Save your work with git:

```bash
git status
git add <the files you changed>
git commit -m "Short description of the change"
git push origin main
```

Do not add `.DS_Store`, `.opencode/`, `.env*` files or any `.apk`.

## 6. Release the web app and backend

One command updates **Convex and the Render website** for an environment.

### Release to dev (testing)

```bash
pnpm deploy:render:dev
```

### Release to prod (real customers)

Test on dev first. Then:

```bash
pnpm deploy:render:prod
```

What each command does, in order:

1. Checks that your settings file is complete.
2. Pushes the Convex functions and database rules to that Convex project.
3. Tells Render to build and publish the website.

Render needs a few minutes. Watch progress in the Render dashboard. Open the website after it finishes and sign in to confirm it works.

If you only changed the backend and want to skip Render:

```bash
npx convex dev --env-file .env.local --once      # dev
npx convex deploy --env-file .env.render         # prod
```

For a separate Coolify deployment target, run:

```bash
pnpm convex:deploy:coolify  # deploys Convex using .env.coolify
pnpm build:coolify           # builds Vite using .env.coolify
```

These commands do not change or trigger the Render production service. Coolify controls when its website service builds and publishes.

## 7. Build and publish the Android app (APK)

The APK is too large for git, so it is stored in **Convex file storage**. People download it from a stable link:

- Dev: `https://outstanding-jellyfish-28.convex.site/apk`
- Prod: `https://wandering-retriever-509.convex.site/apk`

That link always serves the **newest** uploaded APK. The website's download buttons point to the same link.

### 7.1 One-time Android setup

Add these to your shell profile (for example `~/.zshrc`), then open a new terminal:

```bash
export ANDROID_HOME=$HOME/Library/Android/sdk
export JAVA_HOME="$HOME/Library/Java/JavaVirtualMachines/corretto-19.0.2/Contents/Home"
```

> Use Java 19. Newer Java versions fail to build the app.

### 7.2 Build

```bash
pnpm apk:dev     # creates artifacts/volta-dev.apk
pnpm apk:prod    # creates artifacts/volta-prod.apk
```

The script picks the right Convex URL from `mobile/.env.dev` or `mobile/.env.prod`. The build takes a few minutes.

### 7.3 Upload

```bash
bash scripts/upload-apk.sh dev
bash scripts/upload-apk.sh prod
```

Success prints a line like `{"storageId":"..."}`. If prod prints a network error, run the same command again.

### 7.4 Check the link works

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://outstanding-jellyfish-28.convex.site/apk
curl -s -o /dev/null -w "%{http_code}\n" https://wandering-retriever-509.convex.site/apk
```

Both should print `302`. A `302` means the link redirects to the file.

### 7.5 Full APK release in four lines

```bash
pnpm apk:dev && pnpm apk:prod
bash scripts/upload-apk.sh dev
bash scripts/upload-apk.sh prod
# then run the two curl checks above
```

### Google Play bundle (optional)

```bash
pnpm aab:dev
pnpm aab:prod
```

## 8. Manage Convex (backend and data)

Add `--env-file .env.local` for dev, `--env-file .env.render` for Render prod, or `--env-file .env.coolify` for the Coolify target to every command below.

### Look around

```bash
npx convex dashboard --env-file .env.local      # open the dashboard
npx convex logs --env-file .env.local           # live function logs
npx convex data --env-file .env.local           # list tables
npx convex data jobLogs --env-file .env.local   # show rows of one table
npx convex insights --env-file .env.local       # find slow or costly functions
npx convex logs --env-file .env.coolify         # inspect the Coolify Convex deployment
```

The dashboard also has the **Usage** page. Watch **Database I/O**, because the Pro plan includes 2 GB per month.

### Run a function

```bash
npx convex run --env-file .env.local platform:ensurePlatformAdmin '{}'
```

### Backups

Make a backup before any risky change, especially on prod.

```bash
npx convex export --env-file .env.render --path ~/Downloads/prod-backup.zip
```

Restore a backup. **This replaces all data in that environment.** Do it on dev first.

```bash
npx convex import --replace-all -y --env-file .env.local ~/Downloads/backup.zip
```

### Convex settings (environment variables)

```bash
npx convex env list --env-file .env.local
npx convex env get NAME --env-file .env.local
npx convex env set NAME "value" --env-file .env.local
# If the value starts with dashes (like JWT_PRIVATE_KEY), put -- before the name:
npx convex env set --env-file .env.local -- JWT_PRIVATE_KEY "$VALUE"
npx convex env list --env-file .env.coolify     # inspect its Convex variables
```

### Scheduled jobs (cron)

Jobs are controlled from the app: sign in as **platform admin**, open **Cron Jobs**, and use the **Job schedules** card. Every job has a run interval in minutes. A single timer runs each minute and starts only the jobs that are due.

| Job | Default | What it does |
| --- | --- | --- |
| AI meter reading uploads | every 10 min | Safety net. Uploads are also processed right away. |
| WhatsApp reminder recovery | every 30 min | Resends reminders that did not go out. |
| Job log cleanup | every 60 min | Deletes old log rows (older than 7 days or beyond the newest 500). |

Keeping these intervals long keeps database usage low.

## 9. Secrets and settings

### Convex environment variables (set in each Convex project)

| Name | Purpose |
| --- | --- |
| `JWKS`, `JWT_PRIVATE_KEY` | Sign-in tokens. Do not change them, or everyone is signed out. |
| `SITE_URL` | The website address. |
| `OWNER_PHONE`, `OWNER_PASSWORD` | The first platform admin account. |
| `GEMINI_API_KEY` or `OPENAI_API_KEY` | Reads meter photos (AI). |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_FROM_NUMBER` | Sends WhatsApp messages. |

(Older names `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID`, `WA_FROM_NUMBER` are also read.)

### Rules

- Keep `.env.local`, `.env.render`, and `.env.coolify` private. Never put them in git, chat or email.
- If a key leaks, **rotate it** in its dashboard (Convex, Render, WhatsApp, AI provider) and update the files.
- Dev and prod use different keys. Do not mix them.

### Generate auth keys for a new Convex deployment

Convex Auth needs a matching RSA private key (`JWT_PRIVATE_KEY`) and public key set (`JWKS`). Generate both together. Do not reuse keys from another deployment, and do not replace keys on an existing deployment unless you intend to invalidate its existing sign-in tokens.

From this project folder, run the package action. It prints the two `.env` lines and does not write a file:

```bash
pnpm auth:generate-keys
```

Copy both output lines into the new deployment's private environment configuration (for example, `.env.coolify` if that file is used to configure the Convex deployment). The variables must reach the **Convex functions runtime**; setting them only on the website container does not configure Convex. Keep the private key out of Git and browser/client variables. The keys should be set together on the same deployment. See the [Convex Auth manual key setup](https://labs.convex.dev/auth/setup/manual#configure-private-and-public-key).

## 10. Move to a new Convex project

Use this if you ever need a new Convex project with the same data. Do **dev first**, then prod.

1. Create the new project in the Convex dashboard. Note its two URLs and make a deploy key.
2. In the **old** project, export the data (see Backups) and copy the settings you need:
   `npx convex env list --env-file <old env file>`
3. Update the settings files (`.env.local` or `.env.render`) with the new URLs, deployment name and deploy key. Keep a backup copy of the old file.
4. Set the same Convex environment variables on the new project (see section 8).
5. Push the code: `npx convex deploy --env-file <new env file> -y`
6. Import the data: `npx convex import --replace-all -y --env-file <new env file> <backup.zip>`
7. Update `mobile/.env.dev` or `mobile/.env.prod` with the new Convex URL.
8. Release the website (`pnpm deploy:render:dev` or `:prod`).
9. Rebuild and upload the APKs (section 7). Old APKs still point to the old project.
10. Check sign-in, a bill, a collection and the APK link.

Files stored in Convex (photos, APKs) are not in the data export. Upload the APKs again.

## 11. Troubleshooting

| Problem | What to do |
| --- | --- |
| `convex` asks you to log in | Use `--env-file` with the right file, or run `npx convex login`. |
| Website shows old content after release | Wait for Render to finish. Hard-refresh the page. |
| APK build fails with a Java or `jlink` error | Use Java 19 (Corretto) and set `JAVA_HOME` as in section 7.1. |
| APK link returns `404` or no redirect | Upload an APK again with `scripts/upload-apk.sh`. |
| APK upload shows `PROTOCOL_ERROR` | Run the upload command again. |
| `git push` is rejected for file size | An APK or large file was committed. Remove it from the commit. APKs must stay out of git. |
| App says user is not allowed | Check the user's role and tenant. Rules are enforced in `src/convex/`. |
| Database I/O is high in Convex Usage | Check `npx convex insights`. Increase job intervals in **Cron Jobs**. Avoid reading whole tables in new code. |
| Port is already in use | Stop the other Vite or Convex process, then start again. |
| Mobile keyboard hides a field | Wrap the screen in a `ScrollView` and `KeyboardAvoidingView` (see `mobile/src/app/(auth)/login.tsx`). |

## 12. More documents

Start with `AGENTS.md` for the safety rules. The `docs/` folder is kept on the owner's computer and is not in git, so ask the owner for a copy. It contains:

- `docs/architecture/overview.md` — how the system fits together
- `docs/architecture/convex-backend.md` — backend structure
- `docs/architecture/security-and-tenancy.md` — roles and tenant rules
- `docs/architecture/domain-model.md` — customers, bills, collections
- `docs/inventory/` — routes, features and functions
- `docs/workflows/` — step-by-step business flows
- `docs/architecture/starter-conventions.md` — the original coding conventions for the UI and Convex code

Money, tariff and meter rules, and approval states must only change with a clearly agreed business rule.
