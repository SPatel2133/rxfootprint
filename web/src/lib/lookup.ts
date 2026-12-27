/**
 * A table that is asked for words a reader typed. A plain object also answers to
 * "constructor" and "toString", with a function in place of nothing. This one has
 * no prototype, so it holds the given keys and no others.
 */
export const wordTable = <T>(entries: Record<string, T>): Record<string, T> => Object.assign(Object.create(null) as Record<string, T>, entries);
