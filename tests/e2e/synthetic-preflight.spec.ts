import { test, expect } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

test('bundled preflight scenarios run without loading, importing or mutating signed records', async ({ page }) => {
  const caseCalls: string[] = []; const errors: string[] = [];
  page.on('request', r => { if (/^\/api\/(v1\/|state$)/.test(new URL(r.url()).pathname)) caseCalls.push(r.method() + ' ' + new URL(r.url()).pathname); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/finding-reviews', { waitUntil: 'domcontentloaded' });
  const exercise = page.getByRole('region', { name: 'Synthetic extract preflight exercise', exact: true });
  await expect(exercise.getByLabel('Synthetic preflight result', { exact: true })).toHaveCount(0);
  await exercise.getByText('Open synthetic preflight exercise', { exact: true }).click();
  await expect(exercise.locator('input[type=file], textarea')).toHaveCount(0);
  const choices = [
    ['balanced', 'Sample controls match — exercise only'],
    ['missing_field', 'INVALID_AMOUNT'],
    ['duplicate_transaction', 'DUPLICATE_TRANSACTION'],
    ['mismatched_totals', 'CONTROL_TOTAL_MISMATCH'],
    ['foreign_scope', 'INVALID_SCOPE'],
    ['broken_reversal', 'MISSING_REVERSAL_TARGET'],
  ];
  for (const [scenario, message] of choices) {
    await exercise.getByRole('combobox', { name: 'Synthetic preflight scenario', exact: true }).selectOption(scenario);
    await exercise.getByRole('button', { name: 'Run synthetic preflight', exact: true }).click();
    const result = exercise.getByLabel('Synthetic preflight result', { exact: true });
    await expect(result).toContainText(message); await expect(result).toContainText('Production import authorised: No. Source verified: No. Fraud determined: No.');
    if (scenario === 'balanced' || scenario === 'mismatched_totals') await expect(result).toContainText('16000');
    else await expect(result).toContainText('No computed totals are shown');
  }
  expect(caseCalls).toEqual([]); expect(errors).toEqual([]);
  await expect(page.getByRole('region', { name: 'Workspace finding review desk', exact: true })).not.toContainText('Selected workspace record:');
});

test('changing scenarios, reset and reload discard the prior exercise result', async ({ page }) => {
  await page.goto('/finding-reviews', { waitUntil: 'domcontentloaded' });
  const exercise = page.getByRole('region', { name: 'Synthetic extract preflight exercise', exact: true });
  await exercise.getByText('Open synthetic preflight exercise', { exact: true }).click();
  const run = exercise.getByRole('button', { name: 'Run synthetic preflight', exact: true });
  await run.click(); await expect(exercise.getByRole('status')).toContainText('Sample controls match');
  await exercise.getByRole('combobox', { name: 'Synthetic preflight scenario', exact: true }).selectOption('foreign_scope');
  await expect(exercise.getByLabel('Synthetic preflight result', { exact: true })).toHaveCount(0);
  await run.click(); await expect(exercise).toContainText('INVALID_SCOPE');
  await exercise.getByRole('button', { name: 'Reset exercise', exact: true }).click();
  await expect(exercise.getByLabel('Synthetic preflight result', { exact: true })).toHaveCount(0);
  await expect(exercise.getByRole('combobox', { name: 'Synthetic preflight scenario', exact: true })).toHaveValue('balanced');
  await run.click(); await page.reload(); await expect(exercise.getByLabel('Synthetic preflight result', { exact: true })).toHaveCount(0);
  await expect(exercise.locator('details')).not.toHaveAttribute('open', '');
});

test('exercise results remain readable and within page bounds in light and dark at mobile and desktop widths', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 }); await page.goto('/finding-reviews', { waitUntil: 'domcontentloaded' });
    const exercise = page.getByRole('region', { name: 'Synthetic extract preflight exercise', exact: true });
    await exercise.getByText('Open synthetic preflight exercise', { exact: true }).click();
    await exercise.getByRole('button', { name: 'Run synthetic preflight', exact: true }).click();
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
      const result = exercise.getByLabel('Synthetic preflight result', { exact: true }); await expect(result).toBeVisible();
      const contrast = await result.getByRole('status').evaluate(el => {
        const rgb = (s: string) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const lum = (c: number[]) => c.map(v => { const x = v / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }).reduce((n, x, i) => n + x * [.2126, .7152, .0722][i], 0);
        let parent: Element | null = el; let bg = 'rgb(255,255,255)';
        while (parent) { const color = getComputedStyle(parent).backgroundColor; if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') { bg = color; break; } parent = parent.parentElement; }
        const a = lum(rgb(getComputedStyle(el).color)); const b = lum(rgb(bg)); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      });
      expect(contrast).toBeGreaterThanOrEqual(4.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    }
  }
});
