import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const key = randomBytes(32);

export const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString(value: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
  },
  decryptString(buffer: Buffer) {
    const iv = buffer.subarray(0, 12);
    const tag = buffer.subarray(12, 28);
    const encrypted = buffer.subarray(28);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  }
};

export const dialog = {
  showSaveDialog: async () => { throw new Error('Native dialog is not available in unit tests.'); },
  showOpenDialog: async () => { throw new Error('Native dialog is not available in unit tests.'); },
  showMessageBox: async () => { throw new Error('Native dialog is not available in unit tests.'); },
  showErrorBox: () => undefined
};

export const app = {
  getPath: () => '/tmp/almadesk-test'
};
