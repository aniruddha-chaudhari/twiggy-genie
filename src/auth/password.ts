import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// OWASP's suggested scrypt cost for about 32 MB of memory per hash. Node's own memory cap is just too low for it.
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, salt, 32, COST, (err, key) => (err ? reject(err) : resolve(key)));
});

/** Returns "salt:key". The random salt gives two equal passwords different hashes. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}

/** With no stored hash it still does the slow work, so a missing account takes as long as a wrong password. */
export async function verifyPassword(password: string, stored: string | null | undefined) {
  const [salt = '', key = ''] = (stored ?? `${'0'.repeat(32)}:${'0'.repeat(64)}`).split(':');
  const matches = timingSafeEqual(await derive(password, Buffer.from(salt, 'hex')), Buffer.from(key, 'hex'));
  return matches && Boolean(stored);
}
