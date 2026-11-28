/** Same nested keys as T, every leaf a string: makes the English file mirror the Indonesian one. */
export type Shape<T> = { -readonly [K in keyof T]: T[K] extends string ? string : Shape<T[K]> };
