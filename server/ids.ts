import crypto from 'crypto';

/** Creates a short, prefixed, upper-case identifier such as `AUD-1A2B3C4D`. */
export function newId(prefix: string, length = 8): string {
  return `${prefix}-${crypto.randomUUID().slice(0, length).toUpperCase()}`;
}
