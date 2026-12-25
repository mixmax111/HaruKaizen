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

async function registerFreshUser(page: Page) {
  const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const email = `e2e-s8-${uniqueId}@harukaizen.test`;

  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Crea il tuo account' })).toBeVisible();

  await page.locator('#register-email').fill(email);
  await page.locator('#register-password').fill('KaizenTest123!');
  await page.locator('#register-confirm-password').fill('KaizenTest123!');
  await page.locator('#register-height').fill('178');
  await page.locator('#register-weight').fill('75.5');

  const verifyButton = page.getByRole('button', { name: /Verifica ora/i });
  if (await verifyButton.isVisible().catch(() => false)) {
    await verifyButton.click();
  }
  await expect(page.getByText('Verifica completata')).toBeVisible({ timeout: 25_000 });

  await page.getByRole('button', { name: /Crea account/i }).click();
  await page.waitForURL('**/dashboard', { timeout: 20_000 });
  await expect(page.getByText('Calorie oggi')).toBeVisible();
  return { email };
}

test.describe('Sprint 8 — Muscle Volume Heatmap (MEV/MAV/MRV) & Supersets Live Logger', () => {
  test('creates Superset plan, runs live A1/A2 session with Undo & verifies heatmap threshold persistence', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    await registerFreshUser(page);

    // 1. Open /workouts and create a plan with a Superset block (A1/A2)
    await page.goto('/workouts');
    await expect(page.getByTestId('volume-heatmap-panel')).toBeVisible();

    await page.getByRole('button', { name: /Nuova scheda/i }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.locator('#plan-name-input').fill('Scheda E2E Superset');

    // Add first exercise
    await page.getByRole('button', { name: /Aggiungi esercizio/i }).first().click();
    const searchInput = page.getByPlaceholder('Cerca per nome, gruppo muscolare o attrezzo...');
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Panca Piana');
    const firstPick = page.getByRole('button', { name: /Panca Piana/i }).first();
    await expect(firstPick).toBeVisible();
    await firstPick.click();

    // Add second exercise
    await page.getByRole('button', { name: /Aggiungi esercizio/i }).first().click();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Rematore');
    const secondPick = page.getByRole('button', { name: /Rematore/i }).first();
    await expect(secondPick).toBeVisible();
    await secondPick.click();

    // Select both exercises for block and merge into Superset A1/A2
    const blockChecks = page.locator('input[type="checkbox"][aria-label^="Seleziona "]');
    await expect(blockChecks).toHaveCount(2);
    await blockChecks.nth(0).check();
    await blockChecks.nth(1).check();
    await page.getByTestId('builder-merge-superset-btn').click();
    await expect(page.getByTestId('builder-superset-block-A')).toBeVisible();
    await expect(page.getByTestId('builder-block-badge-A1')).toBeVisible();
    await expect(page.getByTestId('builder-block-badge-A2')).toBeVisible();

    await page.getByRole('button', { name: /^Crea scheda$/i }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText('Scheda E2E Superset')).toBeVisible();

    // 2. Open /workouts/live, start the Superset day and validate A1 -> A2 -> END_OF_ROUND -> Undo
    await page.goto('/workouts/live');
    await expect(page.getByRole('button', { name: /Inizia Sessione/i })).toBeVisible();
    await page.getByRole('button', { name: /Inizia Sessione/i }).click();

    await expect(page.getByTestId('live-block-slot-A1')).toBeVisible();
    await expect(page.getByTestId('live-block-slot-A2')).toBeVisible();

    // Commit A1 set 1 -> auto-focus advances to A2 (no END_OF_ROUND rest)
    await page.getByTestId('live-set-commit-0-0').click();
    await expect(page.getByTestId('live-set-commit-1-0')).toHaveClass(/ring-2/);

    // Commit A2 set 1 -> triggers END_OF_ROUND rest timer
    await page.getByTestId('live-set-commit-1-0').click();
    await expect(page.getByTestId('rest-timer-kind')).toContainText(/Recupero fine giro/i);

    // Undo A2 set 1 -> cancels round rest timer
    await page.getByTestId('live-set-commit-1-0').click();
    await expect(page.getByTestId('rest-timer-kind')).toBeHidden();

    // Re-commit A2 set 1 and finish workout
    await page.getByTestId('live-set-commit-1-0').click();
    await expect(page.getByTestId('rest-timer-kind')).toContainText(/Recupero fine giro/i);

    page.once('dialog', async (dialog) => {
      await dialog.accept();
    });
    await page.getByRole('button', { name: /Termina Allenamento/i }).click();
    await expect(page.getByText(/Sessione Conclusa|Ottimo lavoro/i).first()).toBeVisible();

    // 3. Return to /workouts -> inspect heatmap + test invalid & valid threshold save + reload persistence
    await page.goto('/workouts');
    await expect(page.getByTestId('volume-heatmap-panel')).toBeVisible();
    await page.getByTestId('heatmap-muscle-CHEST').click();
    await expect(page.getByTestId('heatmap-breakdown-tooltip')).toBeVisible();

    await page.getByTestId('heatmap-edit-thresholds-btn').click();
    await expect(page.getByTestId('threshold-editor-modal')).toBeVisible();

    // Invalid ordering (MEV > MRV) triggers inline error alert live and disables submit
    await page.getByTestId('threshold-input-CHEST-mev').fill('25');
    await page.getByTestId('threshold-input-CHEST-mrv').fill('10');
    await expect(page.getByTestId('threshold-validation-error')).toBeVisible();
    await expect(page.getByTestId('threshold-save-btn')).toBeDisabled();

    // Valid custom thresholds enable submit, save, and persist across reload
    await page.getByTestId('threshold-input-CHEST-mev').fill('2');
    await page.getByTestId('threshold-input-CHEST-mavMin').fill('8');
    await page.getByTestId('threshold-input-CHEST-mavMax').fill('14');
    await page.getByTestId('threshold-input-CHEST-mrv').fill('18');
    await expect(page.getByTestId('threshold-save-btn')).toBeEnabled();
    await page.getByTestId('threshold-save-btn').click();
    await expect(page.getByTestId('threshold-editor-modal')).toBeHidden();

    await page.reload();
    await expect(page.getByTestId('volume-heatmap-panel')).toBeVisible();
    await page.getByTestId('heatmap-edit-thresholds-btn').click();
    await expect(page.getByTestId('threshold-input-CHEST-mev')).toHaveValue('2');
    await expect(page.getByTestId('threshold-input-CHEST-mrv')).toHaveValue('18');

    assertCleanDiagnostics(diagnostics);
  });
});
