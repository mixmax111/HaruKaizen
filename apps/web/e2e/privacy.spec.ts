import { expect, test, type Page } from '@playwright/test';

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

const VERBATIM_MEDICAL_DISCLAIMER =
  'HaruKaizen è uno strumento informativo di tracciamento fitness e nutrizione, non fornisce diagnosi né prescrizioni mediche. Consulta un medico o nutrizionista prima di modifiche dietetiche rilevanti.';

test.describe('Public Privacy Policy Route', () => {
  test('1. Anonymous GET /privacy returns HTTP 200 without redirect and displays required sections', async ({
    page,
    context,
  }) => {
    await context.clearCookies();
    const diagnostics = attachDiagnostics(page);

    const response = await page.goto('/privacy');
    expect(response, 'Navigation response for /privacy').not.toBeNull();
    expect(response!.status()).toBe(200);
    await expect(page).toHaveURL(/\/privacy$/);

    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
    await expect(page.getByText('Modalità Standalone (Solo Telefono)')).toBeVisible();
    await expect(page.getByText('Modalità Self-Hosted Sync (Docker / VPS)')).toBeVisible();
    await expect(page.getByText(/Zero pubblicità, zero tracker, zero vendita dati/i)).toBeVisible();
    await expect(page.getByText('POST /api/v1/users/export-data').first()).toBeVisible();
    await expect(page.getByText('DELETE /api/v1/users/account').first()).toBeVisible();
    await expect(page.getByText(VERBATIM_MEDICAL_DISCLAIMER)).toBeVisible();

    assertCleanDiagnostics(diagnostics);
  });

  test('2. Landing page footer links to /privacy cleanly', async ({ page }) => {
    const diagnostics = attachDiagnostics(page);

    await page.goto('/');
    const footerPrivacyLink = page.locator('footer a[href="/privacy"]');
    await expect(footerPrivacyLink).toBeVisible();
    await expect(footerPrivacyLink).toHaveText('Privacy Policy');

    await footerPrivacyLink.click();
    await page.waitForURL('**/privacy');
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();

    assertCleanDiagnostics(diagnostics);
  });

  test('3. /login and /register expose clickable Privacy Policy links to /privacy', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);

    await page.goto('/login');
    const loginPrivacyLink = page.locator('a[href="/privacy"]');
    await expect(loginPrivacyLink).toBeVisible();
    await loginPrivacyLink.click();
    await page.waitForURL('**/privacy');
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();

    await page.goto('/register');
    const registerPrivacyLink = page.locator('a[href="/privacy"]');
    await expect(registerPrivacyLink).toBeVisible();
    await registerPrivacyLink.click();
    await page.waitForURL('**/privacy');
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();

    assertCleanDiagnostics(diagnostics);
  });
});
