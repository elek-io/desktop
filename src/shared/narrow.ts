/**
 * What a value nothing is known about turns out to be.
 *
 * `typeof` and `Array.isArray` narrow an `unknown` to `object` and to `any[]`,
 * neither of which Core's rule set takes: the first has no keys to read and the
 * second is untyped, see contributing/linting.md. The two guards below answer
 * the same question in a shape a read can go on from, and they stand here
 * because both processes and the specs ask it.
 */

/**
 * Whether a value is an object of keys, each holding something unknown.
 *
 * `null` is not, which `typeof` alone says it is.
 *
 * @param value The value to read.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Whether a value is a list of entries, each holding something unknown.
 *
 * @param value The value to read.
 */
export function isList(value: unknown): value is unknown[] {
  return Array.isArray(value);
}
