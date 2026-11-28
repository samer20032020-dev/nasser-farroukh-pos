import crypto from 'node:crypto';
import { EncryptedSyncEnvelope } from './types';

export const SYNC_PBKDF2_ITERATIONS = 100_000;

export function generateSyncPassphrase(): string {
  return crypto.randomBytes(12).toString('base64url');
}

function deriveAesKey(passphrase: string, salt: Buffer, iterations: number): Buffer {
  return crypto.pbkdf2Sync(Buffer.from(passphrase, 'utf8'), salt, iterations, 32, 'sha256');
}

export function encryptSyncPayload(
  plaintextJson: string,
  passphrase: string,
  updatedAt = new Date().toISOString()
): EncryptedSyncEnvelope {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('كلمة سر التشفير يجب أن تكون 4 خانات على الأقل');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveAesKey(passphrase, salt, SYNC_PBKDF2_ITERATIONS);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintextJson, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Append 16-byte GCM auth tag so format matches WebCrypto SubtleCrypto AES-GCM output identically
  const combined = Buffer.concat([ciphertext, authTag]);

  return {
    v: 1,
    alg: 'PBKDF2-SHA256/AES-256-GCM',
    iter: SYNC_PBKDF2_ITERATIONS,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    ct: combined.toString('base64'),
    updatedAt,
  };
}

export function decryptSyncPayload(envelope: EncryptedSyncEnvelope, passphrase: string): string {
  const salt = Buffer.from(envelope.salt, 'base64');
  const iv = Buffer.from(envelope.iv, 'base64');
  const combined = Buffer.from(envelope.ct, 'base64');
  if (combined.length < 16) {
    throw new Error('البيانات المشفرة غير مكتملة');
  }
  const ciphertext = combined.subarray(0, combined.length - 16);
  const authTag = combined.subarray(combined.length - 16);
  const key = deriveAesKey(passphrase, salt, envelope.iter || SYNC_PBKDF2_ITERATIONS);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plain.toString('utf8');
}
