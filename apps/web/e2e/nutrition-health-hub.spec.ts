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

async function registerFreshUserAndReachNutrition(page: Page) {
  const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const email = `e2e-nut-${uniqueId}@harukaizen.test`;

  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Crea il tuo account' })).toBeVisible();

  await page.locator('#register-email').fill(email);
  await page.locator('#register-password').fill('KaizenTest123!');
  await page.locator('#register-confirm-password').fill('KaizenTest123!');
  await page.locator('#register-height').fill('178');
  await page.locator('#register-weight').fill('75');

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

  await page.getByRole('link', { name: 'Nutrizione' }).click();
  await page.waitForURL('**/nutrition', { timeout: 15_000 });
  await expect(
    page.getByRole('heading', { name: /Nutrizione e Diario Pasti/i }),
  ).toBeVisible();

  return { email };
}

test.describe('HaruKaizen Nutrition V2/V3 & Health Hub E2E (SIMPLE & ADVANCED)', () => {
  test('1. SIMPLE mode: strict micro hiding, Hydration add/undo, CREA badge, Favorites/Recents fast-log & Copy Day', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);

    await registerFreshUserAndReachNutrition(page);

    // Progressive Disclosure in SIMPLE: Hydration card visible, Micronutrients & CSV hidden
    const hydrationSection = page.locator('section[aria-label="Idratazione quotidiana"]');
    await expect(hydrationSection).toBeVisible();
    await expect(page.locator('section[aria-label="Dettaglio Micronutrienti"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Importa \/ Esporta/i })).toHaveCount(0);

    // Hydration +500 ml -> +250 ml -> Undo +250 ml
    const [hyd500] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/nutrition/hydration') && res.request().method() === 'POST',
      ),
      hydrationSection.getByRole('button', { name: '+500 ml' }).click(),
    ]);
    expect(hyd500.status()).toBeLessThan(400);
    await expect(hydrationSection).toContainText('500');

    const [hyd250] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/nutrition/hydration') && res.request().method() === 'POST',
      ),
      hydrationSection.getByRole('button', { name: '+250 ml' }).click(),
    ]);
    expect(hyd250.status()).toBeLessThan(400);
    await expect(hydrationSection).toContainText('750');

    const [hydUndo] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/nutrition/hydration/') && res.request().method() === 'DELETE',
      ),
      hydrationSection.getByRole('button', { name: /Annulla ultima registrazione da 250 ml/i }).click(),
    ]);
    expect(hydUndo.status()).toBeLessThan(400);
    await expect(hydrationSection).toContainText('500');
    await expect(hydrationSection).toContainText('1 registrazione');

    // CREA search + Favorite star + 1-click Fast Log (+ 100g)
    await page.getByRole('button', { name: /Aggiungi Alimento/i }).click();
    const searchInput = page.getByPlaceholder('Cerca un alimento per nome o marca...');
    await expect(searchInput).toBeVisible();

    const [searchRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/food/search') && res.status() === 200),
      searchInput.fill('Parmigiano'),
    ]);
    expect(searchRes.status()).toBe(200);

    const creaRow = page
      .locator('div.cursor-pointer')
      .filter({ hasText: 'Parmigiano' })
      .filter({ hasText: 'CREA Italia' })
      .first();
    await expect(creaRow).toBeVisible();

    const [favRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/nutrition/fast-log/favorites') && res.request().method() === 'POST',
      ),
      creaRow.getByRole('button', { name: /Aggiungi .* dai preferiti|Aggiungi .* ai preferiti/i }).click(),
    ]);
    expect(favRes.status()).toBeLessThan(400);

    const [quickLogRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/nutrition/logs') && res.request().method() === 'POST',
      ),
      creaRow.getByRole('button', { name: /\+ 100g/i }).click(),
    ]);
    expect(quickLogRes.status()).toBeLessThan(400);
    await expect(searchInput).toBeHidden();
    await expect(page.getByText(/Parmigiano/i).first()).toBeVisible();

    // Reopen modal without query -> Preferiti (1) and Recenti (1) fast-log lists appear
    await page.getByRole('button', { name: /Aggiungi Alimento/i }).click();
    await expect(page.getByRole('button', { name: /^Preferiti \(1\)$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Recenti \(1\)$/i })).toBeVisible();
    await page.getByRole('button', { name: /^Chiudi$/i }).click();

    // Advance to next day -> Copy Day from yesterday copies Parmigiano log cleanly
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/nutrition/summary') && res.status() === 200),
      page.getByRole('button', { name: 'Giorno successivo' }).click(),
    ]);
    await expect(page.getByText(/Parmigiano/i)).toHaveCount(0);

    const [copyDayRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/nutrition/logs/copy-day') && res.request().method() === 'POST',
      ),
      page.getByRole('button', { name: /Copia giorno da ieri/i }).click(),
    ]);
    expect(copyDayRes.status()).toBeLessThan(400);
    await expect(page.getByText(/Parmigiano/i).first()).toBeVisible();
    await expect(page.locator('section[aria-label="Dettaglio Micronutrienti"]')).toHaveCount(0);

    assertCleanDiagnostics(diagnostics);
  });

  test('2. ADVANCED mode: unlocks 18 Micronutrients, CREA attribution, custom Hydration, V3 cycling & Adaptive TDEE', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);

    await registerFreshUserAndReachNutrition(page);

    // Switch SIMPLE -> ADVANCED
    const sidebarToggle = page.getByTestId('experience-mode-toggle-sidebar');
    await expect(sidebarToggle).toContainText('Semplice');

    const [advPatch] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/settings') && res.request().method() === 'PATCH',
      ),
      sidebarToggle.click(),
    ]);
    expect(advPatch.status()).toBeLessThan(400);
    await expect(sidebarToggle).toContainText('Avanzata');

    // Configure V3 Day Type Cycling + 3000ml custom hydration target
    await page.getByRole('button', { name: /^Target$/i }).click();
    await expect(
      page.getByRole('heading', { name: /Impostazioni Calorie e Target/i }),
    ).toBeVisible();

    await page.getByLabel('Attiva ciclizzazione giorno allenamento e riposo').check();
    await page.locator('#daily-water-target-ml').fill('3000');

    const [settingsSaveRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/settings') && res.request().method() === 'PATCH',
      ),
      page.getByRole('button', { name: /Salva Impostazioni/i }).click(),
    ]);
    expect(settingsSaveRes.status()).toBeLessThan(400);

    const hydrationSection = page.locator('section[aria-label="Idratazione quotidiana"]');
    await expect(hydrationSection).toContainText('/ 3000 ml');
    await expect(hydrationSection).toContainText('Obiettivo personalizzato attivo: 3000 ml');

    // Search & log CREA Salmone (+ 100g) to populate micronutrient breakdown
    await page.getByRole('button', { name: /Aggiungi Alimento/i }).click();
    const searchInput = page.getByPlaceholder('Cerca un alimento per nome o marca...');
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/food/search') && res.status() === 200),
      searchInput.fill('Salmone'),
    ]);

    const salmonRow = page
      .locator('div.cursor-pointer')
      .filter({ hasText: 'Salmone' })
      .filter({ hasText: 'CREA Italia' })
      .first();
    await expect(salmonRow).toBeVisible();
    await expect(salmonRow).toContainText(/micro/);

    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/nutrition/logs') && res.request().method() === 'POST',
      ),
      salmonRow.getByRole('button', { name: /\+ 100g/i }).click(),
    ]);

    // Verify 18 Micronutrients Health Hub + Vitamin/Mineral filters + CREA attribution
    const microSection = page.locator('section[aria-label="Dettaglio Micronutrienti"]');
    await expect(microSection).toBeVisible();
    await expect(microSection.getByRole('heading', { name: 'Micronutrienti Giornalieri' })).toBeVisible();
    await expect(microSection.getByRole('button', { name: 'Tutti (18)' })).toBeVisible();
    await expect(microSection.getByRole('button', { name: 'Vitamine (10)' })).toBeVisible();
    await expect(microSection.getByRole('button', { name: 'Minerali (8)' })).toBeVisible();
    await expect(microSection.getByRole('link', { name: /Fonte CREA/i })).toBeVisible();

    await microSection.getByRole('button', { name: 'Vitamine (10)' }).click();
    await expect(microSection.getByText('Vitamina D')).toBeVisible();
    await expect(microSection.getByText('Potassio')).toHaveCount(0);

    await microSection.getByRole('button', { name: 'Minerali (8)' }).click();
    await expect(microSection.getByText('Potassio')).toBeVisible();
    await expect(microSection.getByText('Vitamina D')).toHaveCount(0);

    await microSection.getByRole('button', { name: 'Tutti (18)' }).click();

    // Adaptive TDEE card renders cleanly in ADVANCED mode
    await expect(
      page.getByRole('heading', { name: /TDEE Adattivo e Trend Peso/i }),
    ).toBeVisible();
    await expect(page.getByText('Affidabilità Bassa')).toBeVisible();

    // Toggling back to SIMPLE immediately hides Micronutrients again
    const [simplePatch] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/settings') && res.request().method() === 'PATCH',
      ),
      sidebarToggle.click(),
    ]);
    expect(simplePatch.status()).toBeLessThan(400);
    await expect(sidebarToggle).toContainText('Semplice');
    await expect(page.locator('section[aria-label="Dettaglio Micronutrienti"]')).toHaveCount(0);

    assertCleanDiagnostics(diagnostics);
  });
});
