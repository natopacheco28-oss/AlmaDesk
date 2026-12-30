// Non-secret algorithm parameters. No bootstrap user, password, salt, or
// universal recovery key is stored in this repository.
export const SCRYPT_PARAMS = {
  N: 16384,
  r: 8,
  p: 1,
  keylen: 64
} as const;

export const RECOVERY_CODE_BYTES = 24;
