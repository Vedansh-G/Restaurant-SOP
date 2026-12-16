import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../shared/errors/app-error.ts';

export interface Argon2Parameters {
  memory: number;
  passes: number;
  parallelism: number;
}

const TAG_LENGTH = 32;
const SALT_LENGTH = 16;

/** Generous ceiling for passphrases; it exists to bound the work an anonymous request can cause. */
export const MAX_PASSWORD_LENGTH = 1024;
export const MIN_PASSWORD_LENGTH = 12;

function derive(password: string, salt: Buffer, params: Argon2Parameters, tagLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      { message: Buffer.from(password, 'utf8'), nonce: salt, tagLength, ...params },
      (error, key) => (error ? reject(error) : resolve(Buffer.from(key))),
    );
  });
}

const unpadded = (value: Buffer) => value.toString('base64').replace(/=+$/, '');

/** Returns a standard PHC string: $argon2id$v=19$m=…,t=…,p=…$salt$hash */
export async function hashPassword(password: string, params: Argon2Parameters): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const tag = await derive(password, salt, params, TAG_LENGTH);
  return `$argon2id$v=19$m=${params.memory},t=${params.passes},p=${params.parallelism}$${unpadded(salt)}$${unpadded(tag)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (password.length > MAX_PASSWORD_LENGTH * 2) return false;
  const match = PHC.exec(stored);
  if (!match) return false;
  const expected = Buffer.from(match[5], 'base64');
  const actual = await derive(
    password,
    Buffer.from(match[4], 'base64'),
    { memory: Number(match[1]), passes: Number(match[2]), parallelism: Number(match[3]) },
    expected.byteLength,
  );
  return timingSafeEqual(actual, expected);
}

// Common passwords that satisfy the 12-character minimum. A deliberately small first line of
// defence; a full breached-password corpus is a deployment decision.
const COMMON_PASSWORDS = new Set([
  '123456789012', '1234567890123', '12345678901234', '123456123456', '123123123123',
  '000000000000', '111111111111', '987654321098', 'password1234', 'password12345',
  'password123456', 'passwordpassword', 'password@123', 'password1234!', 'qwertyuiop12',
  'qwertyuiop123', 'qwerty123456', 'qwertyqwerty', '1q2w3e4r5t6y', 'q1w2e3r4t5y6',
  'abcdefghijkl', 'abc123456789', 'abcd12345678', 'iloveyou1234', 'iloveyouiloveyou',
  'welcome12345', 'welcome@1234', 'administrator', 'admin1234567', 'admin@123456',
  'letmein12345', 'changeme1234', 'football1234', 'restaurant123', 'restaurant1234',
  'india1234567', 'india@123456', 'asdfghjkl123', 'zxcvbnm12345', 'trustno12345',
]);

/** Throws a 400 AppError when a new password does not meet the policy. */
export function assertAcceptableNewPassword(password: string): void {
  const length = Array.from(password).length;
  if (length < MIN_PASSWORD_LENGTH) {
    throw new AppError(400, 'PASSWORD_TOO_SHORT', `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (length > MAX_PASSWORD_LENGTH) {
    throw new AppError(400, 'PASSWORD_TOO_LONG', `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`);
  }
  const characters = Array.from(password);
  if (COMMON_PASSWORDS.has(password.toLowerCase()) || characters.every((c) => c === characters[0])) {
    throw new AppError(400, 'PASSWORD_TOO_COMMON', 'This password is too common. Choose a different one.');
  }
}
