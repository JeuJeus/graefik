// Pure: checks that untrusted JSON has an expected shape.

/** Passes only a value of type T. */
export type Check<T> = (value: unknown) => value is T;

/** A check for each field of T, each as narrow as the field: none can be left out. */
export type Checks<T> = { readonly [K in keyof T]-?: Check<T[K]> };

export const isString: Check<string> = (value) => typeof value === "string";
export const isNumber: Check<number> = (value) => typeof value === "number";
export const isBoolean: Check<boolean> = (value) => typeof value === "boolean";
export const optional =
  <T>(check: Check<T>): Check<T | undefined> =>
  (value) =>
    value === undefined || check(value);
export const listOf =
  <T>(check: Check<T>): Check<readonly T[]> =>
  (value) =>
    Array.isArray(value) && value.every(check);

/** One of values, a fixed set such as the generated API types list. */
export const oneOf =
  <T extends string>(values: readonly T[]): Check<T> =>
  (value): value is T =>
    values.some((allowed) => allowed === value);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Every field of T must pass its check (fields T doesn't have are ignored). */
export const shaped =
  <T>(fields: Checks<T>): Check<T> =>
  (value): value is T =>
    isRecord(value) && Object.entries<Check<unknown>>(fields).every(([name, check]) => check(value[name]));

export const optionalStrings = optional(listOf(isString));
