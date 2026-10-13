/**
 * Client-side input caps, mirroring the practical sizes the backend enforces
 * or that the data model implies (most schema fields are free strings without
 * explicit validators, so these keep entries consistent and readable in the
 * tables that render them).
 *
 * Where the backend DOES enforce a limit (settings zones ≤ 60 chars,
 * aiPromptExtra ≤ 1000, model name ≤ 80), the UI cap matches it exactly so
 * users never type something the server will reject.
 */
export const LIMITS = {
  /** Maximum client IDs processed by one atomic bill-generation transaction. */
  billGenerationClientBatchSize: 200,
  /** Person / client / tenant names */
  name: 60,
  /** Family / secondary name part */
  family: 60,
  /** Single-line address parts (address, building, street, cabinet location) */
  address: 120,
  /** Free-text one-liner (task titles, expense descriptions) */
  shortText: 120,
  /** Device codes: TVC-010, SW-201, CB-101, TV-A, client CL-000123 */
  code: 24,
  /** E.164 phone entry incl. spaces, e.g. "+961 3 123 456" */
  phone: 24,
  /** Account identifiers entered by hand (bldg unit, expense ref codes) */
  refCode: 40,
  /** Multi-paragraph descriptions (task, template, switch notes) */
  description: 500,
  /** Message template body (WhatsApp texts stay well under this) */
  templateBody: 1000,
  /** WhatsApp display name for a template */
  templateName: 60,
  /** Money / reading numeric entries — digits only, keeps formats sane */
  numeric: 12,
  /** GPS coordinate entry "33.89381" */
  gps: 10,
  /** Temporary passwords entered by admins */
  password: 64,
} as const;
