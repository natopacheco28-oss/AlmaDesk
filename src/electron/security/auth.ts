import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual
} from 'node:crypto';

import { RECOVERY_CODE_BYTES, SCRYPT_PARAMS } from './credentials.js';

const FORMAT = 'scrypt-v1';
const DUMMY_SALT = randomBytes(16);

interface DerivedParams {
  N: number;
  r: number;
  p: number;
}

function derive(
  password: string,
  salt: Buffer,
  params: DerivedParams = SCRYPT_PARAMS
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      SCRYPT_PARAMS.keylen,
      { N: params.N, r: params.r, p: params.p },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      }
    );
  });
}

function encode(value: Buffer) {
  return value.toString('base64');
}

function decode(value: string) {
  return Buffer.from(value, 'base64');
}

async function hashSecret(secret: string) {
  if (secret.length < 12) {
    throw new Error('El secreto debe tener al menos 12 caracteres.');
  }

  const salt = randomBytes(16);
  const hash = await derive(secret, salt);
  return [
    FORMAT,
    SCRYPT_PARAMS.N,
    SCRYPT_PARAMS.r,
    SCRYPT_PARAMS.p,
    encode(salt),
    encode(hash)
  ].join('$');
}

export async function hashPassword(password: string) {
  if (password.length < 12 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw new Error('La contraseña debe tener 12 caracteres, una letra y un número.');
  }

  return hashSecret(password);
}

export async function hashRecoveryCode(code: string) {
  return hashSecret(code);
}

export async function verifyHash(password: string, stored: string) {
  try {
    const parts = stored.split('$');
    let salt: Buffer;
    let expected: Buffer;
    let params: DerivedParams = SCRYPT_PARAMS;

    if (parts[0] === FORMAT && parts.length === 6) {
      params = {
        N: Number(parts[1]),
        r: Number(parts[2]),
        p: Number(parts[3])
      };
      salt = decode(parts[4]);
      expected = decode(parts[5]);
    } else {
      // Read hashes created by the initial prototype without accepting a
      // hard-coded account or recovery mechanism.
      const legacy = stored.split(':');
      if (legacy.length !== 2) return false;
      salt = decode(legacy[0]);
      expected = decode(legacy[1]);
    }

    if (!Number.isSafeInteger(params.N) || !Number.isSafeInteger(params.r) || !Number.isSafeInteger(params.p)) {
      return false;
    }

    const actual = await derive(password, salt, params);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/** Keep the work factor similar when the username does not exist. */
export async function verifyUnknownUser(password: string) {
  await derive(password, DUMMY_SALT);
  return false;
}

export function generateRecoveryCode() {
  return `ALMA-${randomBytes(RECOVERY_CODE_BYTES).toString('base64url')}`;
}

export async function verifyRecoveryCode(code: string, stored: string | null) {
  if (!stored) return false;
  return verifyHash(code, stored);
}

export function auditFingerprint(value: string) {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}
