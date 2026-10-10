export const OFFICIAL_OPENAI_BASE_URL = "https://api.openai.com/v1";

/**
 * The platform API key must only ever be sent to OpenAI's official endpoint.
 * Tenant-configured gateways turn this request into SSRF and can capture the
 * Authorization header, so custom endpoints are intentionally unsupported.
 */
export function normalizeApprovedOpenAiBaseUrl(value?: string): string {
  const raw = value?.trim();
  if (!raw) return OFFICIAL_OPENAI_BASE_URL;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("OpenAI base URL must use the official HTTPS endpoint");
  }

  const normalized = url.toString().replace(/\/+$/, "");
  if (normalized !== OFFICIAL_OPENAI_BASE_URL) {
    throw new Error("OpenAI base URL must use the official HTTPS endpoint");
  }
  return OFFICIAL_OPENAI_BASE_URL;
}

export const MAX_IMAGE_UPLOAD_BYTES = 15 * 1024 * 1024;
export const MAX_EXPENSE_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const IMAGE_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const EXPENSE_CONTENT_TYPES = new Set([...IMAGE_CONTENT_TYPES, "application/pdf"]);

export function assertAllowedUpload(
  contentType: string | undefined,
  size: number,
  options: { kind: "image" | "expense" },
): void {
  const allowed = options.kind === "image" ? IMAGE_CONTENT_TYPES : EXPENSE_CONTENT_TYPES;
  const maxBytes = options.kind === "image" ? MAX_IMAGE_UPLOAD_BYTES : MAX_EXPENSE_ATTACHMENT_BYTES;
  if (!contentType || !allowed.has(contentType.toLowerCase())) {
    throw new Error(
      options.kind === "image"
        ? "Only JPEG, PNG, and WebP images are allowed"
        : "Only JPEG, PNG, WebP, and PDF attachments are allowed",
    );
  }
  if (!Number.isFinite(size) || size <= 0 || size > maxBytes) {
    throw new Error(`Upload must be smaller than ${maxBytes / (1024 * 1024)} MB`);
  }
}
