# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS build
WORKDIR /app
RUN npm install --global pnpm@10.34.11

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store

COPY . .
ARG VITE_CONVEX_URL
ARG VITE_CONVEX_SITE_URL
ARG VITE_APP_ENV=prod
RUN node --input-type=module -e 'for (const name of ["VITE_CONVEX_URL", "VITE_CONVEX_SITE_URL"]) { try { const url = new URL(process.env[name]); if (url.protocol !== "https:" || url.username || url.password) throw new Error(); } catch { throw new Error(`${name} must be a public HTTPS URL without credentials`); } }' \
    && pnpm build

FROM nginxinc/nginx-unprivileged:stable-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/ /srv/volta/
USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1