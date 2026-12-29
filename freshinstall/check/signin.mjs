// Signing in. Sample mode signs a made-up person in on the first visit. Live mode goes through the console's
// own sign-in (SAML) to the IAM Identity Center sign-in pages: user name, password, then a code from an
// authenticator app, worked out here from the test user's TOTP secret. The password and the secret are read
// from owner-only files and never printed, logged or put in the report or a screenshot.

import { createHmac } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

// Signed in when it returns; throws when a page or a setting is not there.
export async function signIn(page, s) {
  await page.goto(`${s.base}/`);
  if (s.mode === 'sample') {
    await page.getByText('Signed in as').first().waitFor({ timeout: 20000 });
    return;
  }
  const user = process.env.TW_CHECK_USER;
  const password = secretFile('TW_CHECK_PASSWORD_FILE');
  const totp = secretFile('TW_CHECK_TOTP_FILE');
  if (!user) throw new Error('set TW_CHECK_USER (the sandbox test user)');
  // Identity Center's pages: one step at a time. Found by label words, as a person would.
  await page.getByLabel(/user ?name/i).first().fill(user, { timeout: 30000 });
  await page.getByRole('button', { name: /^next$/i }).click();
  await page.getByLabel(/password/i).first().fill(password, { timeout: 30000 });
  await page.getByRole('button', { name: /sign in|next/i }).first().click();
  await page.getByLabel(/code|mfa/i).first().fill(code(totp), { timeout: 30000 });
  await page.getByRole('button', { name: /sign in|submit|verify/i }).first().click();
  await page.waitForURL(`${s.base}/**`, { timeout: 60000 });
  await page.getByText('Signed in as').first().waitFor({ timeout: 30000 });
}

// The secret in the file this variable names; refused when others can read it.
function secretFile(env) {
  const path = process.env[env];
  if (!path) throw new Error(`set ${env} (an owner-only file)`);
  if ((statSync(path).mode & 0o077) !== 0) throw new Error(`${env} must be readable by its owner only`);
  return readFileSync(path, 'utf8').trim();
}

// RFC 6238 time-based code (SHA-1, 30 seconds, 6 digits), from a base32 secret.
export function code(secret, now = Date.now()) {
  const key = base32(secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

function base32(text) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of text.replace(/[\s=]/g, '').toUpperCase()) {
    const v = alphabet.indexOf(c);
    if (v < 0) throw new Error('the TOTP secret is not base32');
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
