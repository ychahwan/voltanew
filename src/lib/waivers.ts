/**
 * Payment-waiver helpers. A client can be waived from payment entirely, or
 * individual TV cables / electricity switches can each carry their own waiver
 * so a bill only charges the non-waived services. (TDD: waivers.test.ts)
 */

/** Anything with an optional waiver flag (clients, tvCables, switches). */
export interface Waivable {
  waived?: boolean | null | undefined;
}

/** True only when the waiver flag is explicitly true. */
export function isWaived<T extends Waivable>(entity: T | null | undefined): boolean {
  return entity?.waived === true;
}

/** Keeps only the non-waived services. */
export function billableServices<T extends Waivable>(services: T[]): T[] {
  return services.filter((s) => !isWaived(s));
}
