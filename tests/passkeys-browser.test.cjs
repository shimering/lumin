const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const origin = 'https://lumin.test';
const project = 'pqbayjkypzfxvnksgwwf';
const storageKey = `sb-${project}-auth-token`;
const userId = '11111111-1111-4111-8111-111111111111';
const passkeyId = '22222222-2222-4222-8222-222222222222';
const user = { id: userId, email: 'staff@clinic.test', user_metadata: {} };
const token = [
  { alg: 'HS256', typ: 'JWT' },
  { sub: userId, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' }
].map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).concat('fixture').join('.');
const session = { access_token: token, refresh_token: 'fixture-refresh', token_type: 'bearer', expires_in: 3600, user };

test('staff passkeys enroll, sign in only with an active profile, and can be removed', async t => {
  const browser = await chromium.launch({ channel: process.env.LUMIN_TEST_BROWSER_CHANNEL || 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true
  } });

  let active = true;
  let language = 'en';
  let registered = null;
  let registrationPrompts = 0;
  const challenges = new Map();
  const newChallenge = kind => {
    const value = randomBytes(32).toString('base64url');
    challenges.set(kind, value);
    return value;
  };
  function verifyCredential(kind, body) {
    assert.equal(body.challenge_id, kind);
    assert.equal(body.credential.type, 'public-key');
    const clientData = JSON.parse(Buffer.from(body.credential.response.clientDataJSON, 'base64url'));
    assert.equal(clientData.type, kind === 'register' ? 'webauthn.create' : 'webauthn.get');
    assert.equal(clientData.origin, origin);
    assert.equal(clientData.challenge, challenges.get(kind));
    challenges.delete(kind);
  }

  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (value, status = 200) => route.fulfill({ json: value, status, headers: { 'access-control-allow-origin': '*' } });
    if (url.origin === origin) {
      const file = path.resolve(root, url.pathname === '/' ? 'index.html' : '.' + url.pathname);
      if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
      return route.fulfill({ status: 404 });
    }
    if (url.hostname !== `${project}.supabase.co`) return route.abort();
    const body = request.postDataJSON();
    switch (url.pathname) {
      case '/functions/v1/user-login':
        assert.equal(body.identifier, 'staff');
        return body.password === 'correct' ? json(session) : json({ error: 'Invalid login' }, 401);
      case '/auth/v1/user':
        return json(user);
      case '/auth/v1/logout':
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
      case '/rest/v1/user_profiles':
        return json({ user_id: userId, email: user.email, full_name: 'Clinic staff', login_name: 'staff', active,
          ui_language: language, access_roles: { id: 'staff', name: 'Staff', is_admin: false, role_permissions: [] } });
      case '/auth/v1/passkeys':
        return json(registered ? [registered] : []);
      case '/auth/v1/passkeys/registration/options':
        registrationPrompts += 1;
        return json({ challenge_id: 'register', options: {
          challenge: newChallenge('register'), rp: { id: 'lumin.test', name: 'Lumin' },
          user: { id: Buffer.from(userId).toString('base64url'), name: user.email, displayName: 'Clinic staff' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }], attestation: 'none',
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
        } });
      case '/auth/v1/passkeys/registration/verify':
        verifyCredential('register', body);
        registered = { id: passkeyId, friendly_name: '<Clinic passkey>', created_at: '2026-12-04T10:00:00Z' };
        return json(registered);
      case '/auth/v1/passkeys/authentication/options':
        return json({ challenge_id: 'login', options: { challenge: newChallenge('login'), rpId: 'lumin.test', userVerification: 'required' } });
      case '/auth/v1/passkeys/authentication/verify':
        verifyCredential('login', body);
        return registered ? json(session) : json({ message: 'Passkey removed', error_code: 'webauthn_credential_not_found' }, 400);
      case `/auth/v1/passkeys/${passkeyId}`:
        assert.equal(request.method(), 'DELETE');
        registered = null;
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
      default:
        return json([]);
    }
  });

  await page.goto(`${origin}/?view=settings`, { waitUntil: 'domcontentloaded' });
  const signIn = page.getByRole('button', { name: 'Sign in with a passkey' });
  const credentials = page.locator('#settings-passkeys-card');
  const password = credentials.getByLabel('Current password', { exact: true });
  async function signOut() {
    await Promise.all([
      page.waitForEvent('framenavigated', frame => frame === page.mainFrame()),
      page.locator('#settings-logout-button').click()
    ]);
    await signIn.waitFor();
  }
  await signIn.waitFor();
  assert.ok((await signIn.boundingBox()).height >= 44);
  await page.locator('#login-identifier').fill('staff');
  await page.locator('#login-password').fill('correct');
  await page.locator('#login-submit').click();
  await credentials.getByText('No passkeys added yet.').waitFor();
  await password.fill('wrong');
  await credentials.getByRole('button', { name: 'Add passkey' }).click();
  await credentials.getByText('Could not verify your current password.', { exact: false }).waitFor();
  assert.equal(registrationPrompts, 0);
  await password.fill('correct');
  await credentials.getByRole('button', { name: 'Add passkey' }).click();
  await credentials.getByText('Passkey added.', { exact: true }).waitFor();
  await credentials.getByText('<Clinic passkey>', { exact: false }).waitFor();
  assert.equal(await password.inputValue(), '');
  assert.equal(registrationPrompts, 1);

  await signOut();
  active = false;
  await signIn.click();
  await page.locator('#login-error').getByText('This staff account could not be authorized.', { exact: false }).waitFor();
  assert.equal(await page.evaluate(key => localStorage.getItem(key), storageKey), null);
  active = true;
  language = 'ar';
  await signIn.click();
  await credentials.getByText('<Clinic passkey>', { exact: false }).waitFor();
  const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
  assert.equal(stored.user.id, userId);
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');

  await credentials.getByRole('button', { name: 'إزالة مفتاح المرور' }).click();
  await credentials.getByRole('button', { name: 'تأكيد الإزالة' }).click();
  await credentials.getByText('تمت إزالة مفتاح المرور.', { exact: true }).waitFor();
  await credentials.getByText('لم تُضف أي مفاتيح مرور بعد.').waitFor();
  await signOut();
  await signIn.click();
  await page.locator('#login-error').getByText('Could not sign in with a passkey.', { exact: false }).waitFor();
  assert.equal(await page.evaluate(key => localStorage.getItem(key), storageKey), null);
});
