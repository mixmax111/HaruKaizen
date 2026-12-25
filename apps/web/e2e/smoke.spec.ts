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

async function registerFreshUserAndReachDashboard(page: Page) {
  const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const email = `e2e-${uniqueId}@harukaizen.test`;

  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Crea il tuo account' })).toBeVisible();

  await page.locator('#register-email').fill(email);
  await page.locator('#register-password').fill('KaizenTest123!');
  await page.locator('#register-confirm-password').fill('KaizenTest123!');
  await page.locator('#register-height').fill('178');
  await page.locator('#register-weight').fill('75,5');

  const verifyButton = page.getByRole('button', { name: /Verifica ora/i });
  if (await verifyButton.isVisible().catch(() => false)) {
    await verifyButton.click();
  }
  await expect(page.getByText('Verifica completata')).toBeVisible({ timeout: 25_000 });

  const submitButton = page.getByRole('button', { name: /Crea account/i });
  await expect(submitButton).toBeEnabled();
  await submitButton.click();

  await expect(page.getByText('Preparazione del tuo spazio')).toBeVisible();
  await page.waitForURL('**/dashboard', { timeout: 15_000 });
  await expect(page.getByText('Calorie oggi')).toBeVisible();

  return { email };
}

test.describe('HaruKaizen Web E2E Smoke Journeys', () => {
  test('1. Landing & Theme: renders Soft & Zen Italian UI and toggles Light/Dark theme', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);

    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Allenati con costanza\./i })
    ).toBeVisible();
    await expect(page.getByText('Nutriti con equilibrio.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Accedi', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Inizia ora/i }).first()).toBeVisible();

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(
      /\b(BOOT_SEQUENCE|SYS_AUTH|ROOT_ACCESS|KERNEL_PANIC|HACK_MODE|0x[0-9a-f]{4,})\b/i
    );

    const html = page.locator('html');
    await expect(html).toHaveClass(/\blight\b/);

    await page.getByRole('button', { name: /Passa al tema scuro/i }).click();
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(html).not.toHaveClass(/\blight\b/);

    await page.getByRole('button', { name: /Passa al tema chiaro/i }).click();
    await expect(html).toHaveClass(/\blight\b/);
    await expect(html).not.toHaveClass(/\bdark\b/);

    assertCleanDiagnostics(diagnostics);
  });

  test('2. Auth Registration + ALTCHA + Splash: completes registration and reaches /dashboard', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);

    await registerFreshUserAndReachDashboard(page);
    await expect(page.getByText('Peso attuale')).toBeVisible();
    await expect(page.getByText('Allenamenti della settimana')).toBeVisible();

    assertCleanDiagnostics(diagnostics);
  });

  test('3. ExperienceMode Progressive Disclosure: Semplice <-> Avanzata persists across reload', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);

    await registerFreshUserAndReachDashboard(page);

    const sidebarToggle = page.getByTestId('experience-mode-toggle-sidebar');
    await expect(sidebarToggle).toBeVisible();
    await expect(sidebarToggle).toContainText('Semplice');

    const exportButton = page.getByRole('button', {
      name: /Importa o esporta dati \(CSV \/ JSON\)/i,
    });
    await expect(exportButton).toBeHidden();

    const [patchAdvResponse] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/settings') && res.request().method() === 'PATCH'
      ),
      sidebarToggle.click(),
    ]);
    expect(patchAdvResponse.status()).toBeLessThan(400);

    await expect(sidebarToggle).toContainText('Avanzata');
    await expect(exportButton).toBeVisible();

    await page.reload();
    await page.waitForURL('**/dashboard', { timeout: 15_000 });
    await expect(page.getByTestId('experience-mode-toggle-sidebar')).toContainText('Avanzata');
    await expect(exportButton).toBeVisible();

    const [patchSimpleResponse] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/settings') && res.request().method() === 'PATCH'
      ),
      page.getByTestId('experience-mode-toggle-sidebar').click(),
    ]);
    expect(patchSimpleResponse.status()).toBeLessThan(400);

    await expect(page.getByTestId('experience-mode-toggle-sidebar')).toContainText('Semplice');
    await expect(exportButton).toBeHidden();

    await page.reload();
    await page.waitForURL('**/dashboard', { timeout: 15_000 });
    await expect(page.getByTestId('experience-mode-toggle-sidebar')).toContainText('Semplice');

    assertCleanDiagnostics(diagnostics);
  });

  test('4. Nutrition & Recipes: opens CreateRecipeModal and LogFoodModal cleanly', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);

    await registerFreshUserAndReachDashboard(page);

    await page.getByRole('link', { name: 'Nutrizione' }).click();
    await page.waitForURL('**/nutrition', { timeout: 15_000 });
    await expect(
      page.getByRole('heading', { name: /Nutrizione e Diario Pasti/i })
    ).toBeVisible();

    await page.getByRole('button', { name: /^Ricetta$/i }).click();
    await expect(
      page.getByRole('heading', { name: /Nuova Ricetta Personalizzata/i })
    ).toBeVisible();

    const ingredientInput = page.getByPlaceholder('Cerca ingrediente da aggiungere...');
    const searchResponsePromise = page
      .waitForResponse((res) => res.url().includes('/food') && res.status() < 500, {
        timeout: 5_000,
      })
      .catch(() => null);
    await ingredientInput.fill('avena');
    await searchResponsePromise;
    await page.getByRole('button', { name: /^Annulla$/i }).click();
    await expect(
      page.getByRole('heading', { name: /Nuova Ricetta Personalizzata/i })
    ).toBeHidden();

    await page.getByRole('button', { name: /Aggiungi Alimento/i }).click();
    await expect(page.getByPlaceholder('Cerca un alimento per nome o marca...')).toBeVisible();
    await page.getByRole('button', { name: /^Ricette \(/i }).click();
    await expect(page.getByRole('button', { name: /^Annulla$/i })).toBeVisible();
    await page.getByRole('button', { name: /^Annulla$/i }).click();

    assertCleanDiagnostics(diagnostics);
  });

  test('5. Workouts: renders workouts page, plan builder modal, and live session entry', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);

    await registerFreshUserAndReachDashboard(page);

    await page.getByRole('link', { name: 'Allenamenti' }).click();
    await page.waitForURL('**/workouts', { timeout: 15_000 });
    await expect(
      page.getByRole('heading', { name: /Schede di Allenamento/i })
    ).toBeVisible();

    await page.getByRole('button', { name: /Nuova scheda/i }).click();
    await expect(
      page.getByRole('switch', { name: /Imposta come scheda attiva/i })
    ).toBeVisible();
    await page.getByRole('button', { name: /^Annulla$/i }).click();

    await page.getByRole('button', { name: /Avvia Sessione Live/i }).click();
    await page.waitForURL('**/workouts/live', { timeout: 15_000 });
    await expect(
      page.getByRole('heading', { name: /Sessione di Allenamento/i })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Inizia Sessione/i })).toBeVisible();

    assertCleanDiagnostics(diagnostics);
  });

  test('6. Progress & Web -> Mobile QR Pairing Modal: SVG QR, payload, timer, Regenerate & Revoke work cleanly', async ({
    page,
    context,
  }) => {
    const diagnostics = attachDiagnostics(page);
    const pairingApiFailures: string[] = [];

    page.on('response', (response) => {
      if (response.url().includes('/api/v1/auth/pairing') && response.status() >= 400) {
        pairingApiFailures.push(`${response.status()} ${response.url()}`);
      }
    });

    try {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    } catch {
      // Clipboard permission may not be required if UI copy feedback is verified
    }

    await registerFreshUserAndReachDashboard(page);

    await page.getByRole('link', { name: 'Progressi' }).click();
    await page.waitForURL('**/progress', { timeout: 15_000 });
    await expect(
      page.getByRole('heading', { name: /Progressi Fisici & Foto/i })
    ).toBeVisible();

    const [createRes] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/auth/pairing/create') &&
          res.request().method() === 'POST'
      ),
      page.getByRole('button', { name: /Collega Smartphone/i }).click(),
    ]);
    expect(createRes.status()).toBeLessThan(400);

    const dialog = page.getByRole('dialog', { name: /Collega Smartphone/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Codice attivo')).toBeVisible();

    const qrSvg = dialog.locator('svg[role="img"][aria-label*="Codice QR"]');
    await expect(qrSvg).toBeVisible();
    const pathD = await qrSvg.locator('path').getAttribute('d');
    expect(pathD).toBeTruthy();
    expect(pathD!.length).toBeGreaterThan(20);

    await expect(dialog.locator('[aria-live="polite"]')).toContainText(/\d{2}:\d{2}/);

    const codeLocator = dialog.locator('.font-mono.select-all');
    const initialCode = (await codeLocator.innerText()).trim();
    expect(initialCode.length).toBeGreaterThanOrEqual(4);

    await dialog.getByRole('button', { name: /Copia link/i }).click();
    await expect(dialog.getByText('Link copiato')).toBeVisible();

    const copiedUri = await page
      .evaluate(() => navigator.clipboard.readText())
      .catch(() => '');
    if (copiedUri) {
      expect(copiedUri).toContain('harukaizen://pair?');
      expect(copiedUri).toContain(`code=${encodeURIComponent(initialCode)}`);
    }

    const [regenCreateRes] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/auth/pairing/create') &&
          res.request().method() === 'POST'
      ),
      dialog.getByRole('button', { name: /Rigenera codice/i }).click(),
    ]);
    expect(regenCreateRes.status()).toBeLessThan(400);

    await expect(dialog.getByText('Codice attivo')).toBeVisible();
    await expect
      .poll(async () => (await codeLocator.innerText()).trim(), { timeout: 10_000 })
      .not.toBe(initialCode);
    await expect(qrSvg).toBeVisible();

    const [revokeRes] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/auth/pairing/') &&
          res.request().method() === 'DELETE'
      ),
      dialog.getByRole('button', { name: /^Revoca$/i }).click(),
    ]);
    expect(revokeRes.status()).toBeLessThan(400);

    await expect(dialog.getByText('Codice revocato')).toBeVisible();
    await expect(
      dialog.getByText('Il codice precedente è stato revocato per sicurezza.')
    ).toBeVisible();

    expect(pairingApiFailures).toEqual([]);
    assertCleanDiagnostics(diagnostics);
  });
});
