import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';

interface RuntimeDiagnostics {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
  setAllowExpected2faInvalid401: (allow: boolean) => void;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(encoded: string): Buffer {
  const cleaned = encoded.toUpperCase().replace(/[\s=-]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error(`Segreto Base32 non valido: ${cleaned[i]}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

function generateTotpCode(secretBase32: string, nowMs = Date.now()): string {
  const secret = base32Decode(secretBase32);
  const counter = Math.floor(nowMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = createHmac('sha1', secret).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(codeInt % 1_000_000).padStart(6, '0');
}

function attachDiagnostics(
  page: Page,
  options?: { allowExpected2faInvalid401?: boolean },
): RuntimeDiagnostics {
  let allowExpected2faInvalid401 = Boolean(options?.allowExpected2faInvalid401);
  let lastTwoFactorFailureAt = 0;

  const diagnostics: RuntimeDiagnostics = {
    pageErrors: [],
    consoleErrors: [],
    serverErrors: [],
    setAllowExpected2faInvalid401(allow: boolean) {
      allowExpected2faInvalid401 = allow;
      if (!allow) {
        lastTwoFactorFailureAt = 0;
      }
    },
  };

  page.on('pageerror', (error) => {
    diagnostics.pageErrors.push(error.message);
  });

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const locationUrl = msg.location()?.url || '';
    const isAnonymousRefresh401 =
      text.includes('401') && locationUrl.includes('/api/v1/auth/refresh');
    const isExpected2faInvalid401 =
      allowExpected2faInvalid401 &&
      text.includes('401') &&
      (locationUrl.includes('/api/v1/auth/login/2fa') ||
        Date.now() - lastTwoFactorFailureAt < 3_000);
    if (!isAnonymousRefresh401 && !isExpected2faInvalid401) {
      diagnostics.consoleErrors.push(`${text}${locationUrl ? ` (${locationUrl})` : ''}`);
    }
  });

  page.on('response', (response) => {
    if (
      allowExpected2faInvalid401 &&
      response.status() === 401 &&
      response.url().includes('/api/v1/auth/login/2fa')
    ) {
      lastTwoFactorFailureAt = Date.now();
    }
    if (response.status() >= 500) {
      diagnostics.serverErrors.push(`${response.status()} ${response.url()}`);
    }
  });

  return diagnostics;
}

function assertCleanDiagnostics(diagnostics: RuntimeDiagnostics) {
  expect(diagnostics.pageErrors, 'Uncaught page errors').toEqual([]);
  expect(diagnostics.consoleErrors, 'Console error messages').toEqual([]);
  expect(diagnostics.serverErrors, 'HTTP 5xx responses').toEqual([]);
}

function setUserRoleInDb(email: string, role: 'USER' | 'ADMIN') {
  const safeEmail = email.replaceAll("'", "''");
  execFileSync(
    'docker',
    [
      'exec',
      'harukaizen-db',
      'psql',
      '-U',
      'harukaizen',
      '-d',
      'harukaizen_db',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `UPDATE users SET role = '${role}' WHERE email = '${safeEmail}';`,
    ],
    { stdio: 'pipe' },
  );
}

async function registerFreshUser(page: Page) {
  const suffix = `${Date.now()}-${randomBytes(4).toString('hex')}`;
  const email = `e2e-pro-${suffix}@harukaizen.test`;

  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Crea il tuo account' })).toBeVisible();

  await page.locator('#register-email').fill(email);
  await page.locator('#register-password').fill('KaizenTest123!');
  await page.locator('#register-confirm-password').fill('KaizenTest123!');
  await page.locator('#register-height').fill('176');
  await page.locator('#register-weight').fill('72,4');

  const verifyButton = page.getByRole('button', { name: /Verifica ora/i });
  if (await verifyButton.isVisible().catch(() => false)) {
    await verifyButton.click();
  }
  await expect(page.getByText('Verifica completata')).toBeVisible({ timeout: 25_000 });

  const submitButton = page.getByRole('button', { name: /Crea account/i });
  await expect(submitButton).toBeEnabled();
  await submitButton.click();

  await page.waitForURL('**/dashboard', { timeout: 15_000 });
  await expect(page.getByText('Calorie oggi')).toBeVisible();

  return { email };
}

test.describe('HaruKaizen Sprint 10–11 Pro E2E Journeys', () => {
  test('1. Wearables (/wearables): Anti-Double-Counting disclaimer, HMAC rotate, CSV import & rendered card values', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    await registerFreshUser(page);

    await page.locator('aside').getByRole('link', { name: 'Wearables' }).click();
    await page.waitForURL('**/wearables', { timeout: 15_000 });

    await expect(
      page.getByText(/Solo informativo — non sommato al bilancio calorico/i).first(),
    ).toBeVisible();

    await page.getByRole('button', { name: /Ruota segreto/i }).click();
    await expect(
      page.getByText(/Segreto HMAC mostrato una sola volta/i),
    ).toBeVisible({ timeout: 10_000 });

    const today = new Date().toISOString().slice(0, 10);
    const extId = `pw-csv-${randomBytes(4).toString('hex')}`;
    const csvContent = [
      'date,steps,sleep_minutes,resting_heart_rate,hrv_rmssd,weight_kg,active_calories_kcal,external_id',
      `${today},10340,460,55,66.4,72.4,480,${extId}`,
    ].join('\n');

    await page.locator('input[type="file"]').setInputFiles({
      name: 'garmin-daily.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csvContent, 'utf-8'),
    });

    const report = page.getByTestId('wearables-import-report');
    await expect(report).toBeVisible({ timeout: 10_000 });
    await expect(report).toContainText('CSV');
    await expect(report).toContainText('Importati');
    await expect(report.locator('p.text-lg.font-bold.text-primary')).toHaveText('1');

    const bioCard = page.getByTestId('web-biometrics-card');
    await expect(bioCard).toBeVisible({ timeout: 10_000 });
    await expect(bioCard).toContainText(/10[.,]?340/);
    await expect(bioCard).toContainText('7h 40m');
    await expect(bioCard).toContainText('55 bpm');
    await expect(bioCard).toContainText('66.4 ms');
    await expect(bioCard).toContainText('480');
    await expect(bioCard).toContainText(/Solo informativo — non sommato al bilancio calorico/i);

    assertCleanDiagnostics(diagnostics);
  });

  test('2. Security & MCP (/security + /login): full 2FA TOTP lifecycle, challenge login, disable & PAT revoke', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    const { email } = await registerFreshUser(page);

    await page.locator('aside').getByRole('link', { name: /Sicurezza & MCP/i }).click();
    await page.waitForURL('**/security', { timeout: 15_000 });

    await expect(
      page.getByRole('heading', { name: /Sicurezza & MCP/i }),
    ).toBeVisible();

    // Setup 2FA & enable via live RFC 6238 TOTP
    await page.getByRole('button', { name: /Configura 2FA/i }).click();
    await expect(
      page.locator('[aria-label="Codice QR per configurare la 2FA TOTP"]'),
    ).toBeVisible({ timeout: 10_000 });
    const secretText = (await page.getByTestId('totp-manual-secret').innerText()).trim();
    expect(secretText.length).toBeGreaterThanOrEqual(16);

    const totpCode = generateTotpCode(secretText);
    await page.locator('#totp-enable-code').fill(totpCode);
    await page.getByRole('button', { name: /^Attiva 2FA$/i }).click();

    const recoveryHeading = page.getByText('Codici di recupero monouso (salvali ora!)');
    await expect(recoveryHeading).toBeVisible({ timeout: 10_000 });
    const recoveryCodes = await recoveryHeading
      .locator('..')
      .locator('..')
      .locator('code')
      .allInnerTexts();
    expect(recoveryCodes).toHaveLength(8);
    await expect(page.getByText('Attiva', { exact: true }).first()).toBeVisible();

    // Logout and verify 2FA challenge on /login
    await page.getByRole('button', { name: "Esci dall'account" }).click();
    await page.waitForURL('**/login', { timeout: 15_000 });

    await page.locator('#login-email').fill(email);
    await page.locator('#login-password').fill('KaizenTest123!');
    const verifyButton = page.getByRole('button', { name: /Verifica ora/i });
    if (await verifyButton.isVisible().catch(() => false)) {
      await verifyButton.click();
    }
    await expect(page.getByText('Verifica completata')).toBeVisible({ timeout: 25_000 });
    await page.getByRole('button', { name: /^Accedi$/i }).click();

    await expect(page.getByText('Verifica in 2 passaggi')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#login-2fa-code')).toBeVisible();

    // Negative check: invalid code rejected with alert (expected 401 on /login/2fa)
    diagnostics.setAllowExpected2faInvalid401(true);
    await page.locator('#login-2fa-code').fill('000000');
    await page.getByRole('button', { name: /Conferma accesso/i }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: /Codice TOTP|non valido/i }),
    ).toBeVisible({ timeout: 10_000 });
    diagnostics.setAllowExpected2faInvalid401(false);

    // Positive check: unused recovery code avoids same-30s TOTP replay
    await page.locator('#login-2fa-code').fill(recoveryCodes[0].trim());
    await page.getByRole('button', { name: /Conferma accesso/i }).click();
    await page.waitForURL('**/dashboard', { timeout: 15_000 });
    await expect(page.getByText('Calorie oggi')).toBeVisible();

    // Disable 2FA on /security using password + second unused recovery code
    await page.locator('aside').getByRole('link', { name: /Sicurezza & MCP/i }).click();
    await page.waitForURL('**/security', { timeout: 15_000 });
    await page.locator('#disable-2fa-password').fill('KaizenTest123!');
    await page.locator('#disable-2fa-code').fill(recoveryCodes[1].trim());
    await page.getByRole('button', { name: /Disattiva 2FA/i }).click();
    await expect(page.getByRole('button', { name: /Configura 2FA/i })).toBeVisible({
      timeout: 10_000,
    });

    // PAT create & instant revoke
    await page.locator('#pat-name').fill('Playwright MCP');
    await page.getByRole('button', { name: /Crea token/i }).click();

    const patValue = page.getByTestId('created-pat-value');
    await expect(patValue).toBeVisible({ timeout: 10_000 });
    expect((await patValue.innerText()).trim().startsWith('hk_pat_')).toBe(true);

    const row = page.locator('tr', { hasText: 'Playwright MCP' });
    await expect(row).toContainText('Attivo');
    await row.getByRole('button', { name: /Revoca/i }).click();
    await expect(row).toContainText('Revocato', { timeout: 10_000 });

    assertCleanDiagnostics(diagnostics);
  });

  test('3. Admin RBAC (/admin USER denied & promoted ADMIN allowed), Light/Dark theme & Simple ↔ Avanzata', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    const { email } = await registerFreshUser(page);

    // Non-ADMIN user must NOT see Admin link in sidebar
    await expect(page.locator('aside').getByRole('link', { name: 'Sistema' })).toHaveCount(0);

    // Direct navigation to /admin shows access denied without triggering 403/5xx
    await page.goto('/admin');
    await expect(
      page.getByRole('alert').filter({ hasText: /Accesso riservato agli amministratori/i }),
    ).toBeVisible({ timeout: 10_000 });

    // Light <-> Dark toggle
    const html = page.locator('html');
    const sidebar = page.locator('aside');
    await expect(html).toHaveClass(/\blight\b/);
    await sidebar.getByRole('button', { name: /Passa al tema scuro/i }).click();
    await expect(html).toHaveClass(/\bdark\b/);
    await sidebar.getByRole('button', { name: /Passa al tema chiaro/i }).click();
    await expect(html).toHaveClass(/\blight\b/);

    // Simple <-> Avanzata experience mode toggle
    const expToggle = page.getByTestId('experience-mode-toggle-sidebar');
    await expect(expToggle).toContainText('Semplice');
    await expToggle.click();
    await expect(expToggle).toContainText('Avanzata', { timeout: 10_000 });
    await expToggle.click();
    await expect(expToggle).toContainText('Semplice', { timeout: 10_000 });

    // Promote user to ADMIN in PG17, reload to refresh JWT role, verify /admin diagnostics, then demote back
    setUserRoleInDb(email, 'ADMIN');
    try {
      await page.reload();
      await expect(page.locator('aside').getByRole('link', { name: 'Sistema' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText('Operativo')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('PostgreSQL 17').first()).toBeVisible();
      await expect(page.getByText('Redis 7', { exact: true })).toBeVisible();
      await expect(page.getByText('Conteggio record principali')).toBeVisible();
      await expect(page.getByText('Archivi Backup PostgreSQL')).toBeVisible();
      await expect(page.getByText(/scripts\/restore-db\.sh/).first()).toBeVisible();
    } finally {
      setUserRoleInDb(email, 'USER');
    }

    assertCleanDiagnostics(diagnostics);
  });

  test('4. Insights (/insights) Hybrid AI Coach smoke (Semplice & Avanzata) & persistent medical disclaimer banner', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    await registerFreshUser(page);

    await page.goto('/insights');
    await expect(page.getByRole('heading', { name: /Coach AI e Analisi/i })).toBeVisible({
      timeout: 15_000,
    });

    const insightsBanner = page.getByTestId('medical-disclaimer-banner');
    await expect(insightsBanner).toBeVisible();
    await expect(insightsBanner).toContainText(/non fornisce diagnosi/i);

    const expToggle = page.getByTestId('experience-mode-toggle-sidebar');
    await expect(expToggle).toContainText('Semplice');
    await expect(page.getByText('Includi foto progressi')).toHaveCount(0);

    await expToggle.click();
    await expect(expToggle).toContainText('Avanzata', { timeout: 10_000 });
    await expect(page.getByText('Includi foto progressi')).toBeVisible();

    await page.goto('/nutrition');
    const nutritionBanner = page.getByTestId('medical-disclaimer-banner');
    await expect(nutritionBanner).toBeVisible({ timeout: 15_000 });
    await expect(nutritionBanner).toContainText(/non fornisce diagnosi/i);

    assertCleanDiagnostics(diagnostics);
  });
});
