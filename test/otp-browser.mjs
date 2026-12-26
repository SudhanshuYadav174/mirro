import { chromium } from 'playwright';
import { createMirro } from '../server/index.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'mirro-otp-ui-'));
let verified = false;
const email = 'ui-otp@example.test',
  password = 'local-test-password';
const emailAuth = {
  register: async () => ({}),
  login: async (e, p) => {
    if (e !== email || p !== password)
      throw Object.assign(new Error('Invalid email or password'), { status: 401 });
    if (!verified)
      throw Object.assign(new Error('Email not verified'), {
        code: 'EMAIL_NOT_VERIFIED',
        status: 403,
      });
    return { user: { email, name: 'UI Verify', emailVerified: true } };
  },
  verify: async (e, otp) => {
    if (e !== email || otp !== '654321')
      throw Object.assign(new Error('Invalid or expired verification code'), { status: 400 });
    verified = true;
  },
  resend: async () => ({}),
};
const service = createMirro({ dataDir: dir, emailAuth, evalEnabled: true });
service.server.listen(0, '127.0.0.1');
await once(service.server, 'listening');
const url = 'http://127.0.0.1:' + service.server.address().port;
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  headless: true,
  args: ['--no-sandbox'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByRole('button', { name: 'Get started', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('UI Verify');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByRole('dialog', { name: 'Verify your email' }).waitFor();
  assert.equal(await page.evaluate(() => !!localStorage.getItem('mirro-session')), false);
  await page.getByLabel('Verification code').fill('111111');
  await page.getByRole('button', { name: 'Verify & continue' }).click();
  await page.getByText('Invalid or expired verification code', { exact: true }).waitFor();
  await page.getByLabel('Verification code').fill('654321');
  await page.getByRole('button', { name: 'Verify & continue' }).click();
  await page.getByRole('heading', { name: /Good to see you/ }).waitFor();
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('mirro-session')).token));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  console.log(
    'Mobile signup, wrong OTP, verified OTP, authenticated workspace and responsive layout passed (mock email provider).',
  );
} finally {
  await browser.close();
  await service.close();
  rmSync(dir, { recursive: true, force: true });
}
