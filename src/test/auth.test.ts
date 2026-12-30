import { describe, expect, it } from 'vitest';

import {
  generateRecoveryCode,
  hashPassword,
  hashRecoveryCode,
  verifyHash,
  verifyRecoveryCode,
  verifyUnknownUser
} from '../electron/security/auth.js';

describe('password and recovery secrets', () => {
  it('hashes with a random salt and verifies only the correct secret', async () => {
    const first = await hashPassword('ClaveSegura123');
    const second = await hashPassword('ClaveSegura123');
    expect(first).not.toBe(second);
    expect(await verifyHash('ClaveSegura123', first)).toBe(true);
    expect(await verifyHash('Incorrecta123', first)).toBe(false);
    expect(await verifyHash('ClaveSegura123', 'formato-invalido')).toBe(false);
  });

  it('enforces password complexity', async () => {
    await expect(hashPassword('corta')).rejects.toThrow();
    await expect(hashPassword('sololetras')).rejects.toThrow();
  });

  it('supports individual, single-use recovery codes', async () => {
    const code = generateRecoveryCode();
    const stored = await hashRecoveryCode(code);
    expect(code.startsWith('ALMA-')).toBe(true);
    expect(await verifyRecoveryCode(code, stored)).toBe(true);
    expect(await verifyRecoveryCode(`${code}x`, stored)).toBe(false);
    expect(await verifyRecoveryCode(code, null)).toBe(false);
    expect(generateRecoveryCode()).not.toBe(code);
  });

  it('performs dummy work for unknown accounts without authenticating', async () => {
    expect(await verifyUnknownUser('CualquierClave123')).toBe(false);
  });
});
