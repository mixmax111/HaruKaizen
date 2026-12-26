import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';

interface RuntimeDiagnostics {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
}

function attachDiagnostics(page: Page): RuntimeDiagnostics {
  const diagnostics: RuntimeDiagnostics = {
    pageErrors: [],
    consoleErrors: [],
    serverErrors: [],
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
    if (!isAnonymousRefresh401) {
      diagnostics.consoleErrors.push(`${text}${locationUrl ? ` (${locationUrl})` : ''}`);
    }
  });

  page.on('response', (response) => {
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
  test('1. Wearables (/wearables): Anti-Double-Counting disclaimer, HMAC secret rotate & CSV import', async ({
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

    assertCleanDiagnostics(diagnostics);
  });

  test('2. Security & MCP (/security): 2FA QR setup, PAT create (hk_pat_*) & instant revoke', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    await registerFreshUser(page);

    await page.locator('aside').getByRole('link', { name: /Sicurezza & MCP/i }).click();
    await page.waitForURL('**/security', { timeout: 15_000 });

    await expect(
      page.getByRole('heading', { name: /Sicurezza & MCP/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: /Configura 2FA/i }).click();
    await expect(
      page.locator('[aria-label="Codice QR per configurare la 2FA TOTP"]'),
    ).toBeVisible({ timeout: 10_000 });
    const secretText = await page.getByTestId('totp-manual-secret').innerText();
    expect(secretText.trim().length).toBeGreaterThanOrEqual(16);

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

  test('3. Admin RBAC (/admin), Light/Dark theme & Simple ↔ Avanzata toggle', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    await registerFreshUser(page);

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

    assertCleanDiagnostics(diagnostics);
  });
});
