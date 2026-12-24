import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/** Encryption for secrets that must be read back, so a copy of the database alone doesn't give them away. */
export interface Seal {
  seal(text: string): string;
  /** Throws if it was sealed with another secret, or changed since. */
  open(sealed: string): string;
}

const IV = 12;
const TAG = 16;

export function sealWith(secret: string, purpose: string): Seal {
  const key = Buffer.from(hkdfSync('sha256', secret, '', `daybook ${purpose}`, 32));
  return {
    seal(text) {
      const iv = randomBytes(IV);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
    },
    open(sealed) {
      const all = Buffer.from(sealed, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', key, all.subarray(0, IV), { authTagLength: TAG });
      decipher.setAuthTag(all.subarray(IV, IV + TAG));
      return Buffer.concat([decipher.update(all.subarray(IV + TAG)), decipher.final()]).toString('utf8');
    },
  };
}
