/// <reference types="vite/client" />

// Keep the runtime-test function registry intentionally narrow. Imported
// shared modules (such as roles.ts) are bundled through the registered entry.
export const modules = import.meta.glob("./**/!(*.*.*)*.*s");
