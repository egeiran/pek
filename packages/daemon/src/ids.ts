import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
// Largest multiple of 62 below 256: bytes at or above it are rejected to avoid modulo bias.
const LIMIT = 248;

/** nanoid-style id, 10 chars from [0-9a-zA-Z]. */
export function newPinId(length = 10): string {
  let id = "";
  while (id.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte < LIMIT) id += ALPHABET[byte % ALPHABET.length];
      if (id.length === length) break;
    }
  }
  return id;
}

/** Ids become file names, so anything outside this charset is rejected at the route. */
export const PIN_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function isValidPinId(id: string): boolean {
  return PIN_ID_PATTERN.test(id);
}
