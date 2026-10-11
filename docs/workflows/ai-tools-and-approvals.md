# AI tools and approvals

The Analyst implementation describes a read-only tool set; its backend checks tenant/platform admin roles and scopes collected data. AI meter reading now separates proposals from billable readings and requires an authorized human approval mutation. Provider output and tool arguments are untrusted and parsed/validated.

The scheduled AI-reading worker intentionally drains the global upload queue. A user-triggered `processNow` action is scoped to that user's active tenant (platform admins retain global scope), preventing one tenant operator from triggering another tenant's provider work.

Remaining review: minimize PII/resources sent to providers, verify all tool resource filters and provider error/cost controls, confirm storage ownership workflow, and inspect WhatsApp/AI retries. Consequential actions must remain server-authorized and auditable; no model output should finalize financial or infrastructure state by itself.
