import { createHash } from 'node:crypto';

/** The SHA-256 of a secret or a key: the only form one is stored in. */
export function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
