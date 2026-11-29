import { test, expect, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1'
      ? route.continue()
      : route.abort(),
  );
});
async function login(page: Page, email = 'synthetic-admin@example.invalid') {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page
    .getByLabel('Password', { exact: true })
    .fill('SYNTHETIC-browser-test-only');
  await page.getByRole('button', { name: /Sign in with email/ }).click();
  await expect(page).toHaveURL(/\/tools$/);
}

test('inquiry drafts save, survive refresh and reject visitor content approval', async ({
  page,
}) => {
  const title = `Synthetic inquiry ${crypto.randomUUID()}`;
  await page.goto('/inquiries');
  await page.getByLabel('Draft title', { exact: true }).fill(title);
  await page
    .getByLabel('Draft content', { exact: true })
    .fill(
      'Please verify the source document for this synthetic record. No claim decision has been made.',
    );
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Draft saved');
  await page.reload();
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await expect(page.getByLabel('Draft title', { exact: true })).toHaveValue(
    title,
  );
  await page
    .getByRole('button', { name: 'Submit for review', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText(
    'Submitted for independent content review',
  );
  await page
    .getByLabel('Reviewer reason', { exact: true })
    .fill('This visitor must not become a named approver.');
  await page
    .getByRole('button', { name: 'Record content review', exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText(
    'named, authorised reviewer',
  );
  await expect(
    page.getByLabel('Draft content', { exact: true }),
  ).toBeDisabled();
});

test('bank import creates proposals and exceptions, rejects duplicates and leaves the ledger unchanged', async ({
  page,
}) => {
  await page.goto('/bank-reconciliation');
  const before = await page.evaluate(
    async () => (await (await fetch('/api/state')).json()).ledger_entries,
  );
  await page
    .getByRole('button', { name: 'Load synthetic CSV example', exact: true })
    .click();
  const unique = crypto.randomUUID();
  const statement = `line_id,date,reference,amount\nBANK-${unique},2026-11-29,SYN-REF-${unique},1250.01\nOTHER-${unique},2026-11-29,UNMATCHED-${unique},200.00`;
  const expected = `line_id,date,reference,amount\nEXPECTED-${unique},2026-11-29,SYN-REF-${unique},1250.01`;
  await page
    .getByLabel('Statement CSV content', { exact: true })
    .fill(statement);
  await page
    .getByLabel('Expected receipts CSV content', { exact: true })
    .fill(expected);
  await page
    .getByRole('button', { name: 'Import and propose matches', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText(
    'No ledger balance was changed',
  );
  await expect(
    page.getByRole('row').filter({ hasText: `BANK-${unique}` }),
  ).toContainText('proposed');
  await expect(
    page.getByRole('row').filter({ hasText: `OTHER-${unique}` }),
  ).toContainText('no match');
  await expect(
    page.getByRole('row').filter({ hasText: `BANK-${unique}` }),
  ).toContainText('1 250.01');
  await page
    .getByRole('button', { name: 'Import and propose matches', exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText('already been imported');
  const after = await page.evaluate(
    async () => (await (await fetch('/api/state')).json()).ledger_entries,
  );
  expect(after).toEqual(before);
  await page.reload();
  await expect(
    page.getByRole('row').filter({ hasText: `BANK-${unique}` }),
  ).toContainText('proposed');
});

test('finance line arithmetic retains cents in the UI and saved record', async ({
  page,
}) => {
  await page.goto('/finance');
  const title = `Synthetic invoice ${crypto.randomUUID()}`;
  await page.getByLabel('Draft title', { exact: true }).fill(title);
  await page
    .getByLabel('Service 1', { exact: true })
    .fill('Synthetic contracted assessment');
  await page.getByLabel('Quantity 1', { exact: true }).fill('2');
  await page.getByLabel('Unit ZAR 1', { exact: true }).fill('100.01');
  await page.getByLabel('Tax assumption (%)', { exact: true }).fill('15');
  await expect(page.locator('.ops-totals')).toContainText('R 230.02');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Draft saved');
  const record = await page.evaluate(
    async (title) =>
      (await (await fetch('/api/enterprise/state')).json()).drafts.find(
        (draft: { title: string }) => draft.title === title,
      ),
    title,
  );
  expect(record.invoice_totals).toEqual({
    subtotal_cents: 20002,
    tax_cents: 3000,
    total_cents: 23002,
  });
  await page.reload();
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await expect(page.locator('.ops-totals')).toContainText('R 230.02');
});

test('legal scenario produces a marked draft, not a filing or saving', async ({
  page,
}) => {
  await page.goto('/legal-escalation');
  await page
    .getByLabel('Estimated sale proceeds (ZAR)', { exact: true })
    .fill('100.00');
  await page.getByLabel('Senior bonds (ZAR)', { exact: true }).fill('200.00');
  await page
    .getByLabel('Municipal arrears (ZAR)', { exact: true })
    .fill('0.00');
  await page.getByLabel('Legal costs (ZAR)', { exact: true }).fill('50.00');
  await expect(page.locator('.ops-scenario')).toContainText('-R 150.00');
  await page
    .getByRole('button', {
      name: 'Start a draft from this scenario',
      exact: true,
    })
    .click();
  await expect(page.getByLabel('Draft content', { exact: true })).toHaveValue(
    /Net scenario: -R 150\.00/,
  );
  await expect(page.getByLabel('Draft content', { exact: true })).toHaveValue(
    /non-positive/,
  );
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Nothing sent or paid');
});

test('radar provider inspector is keyboard dismissible and links to the correct claim', async ({
  page,
}) => {
  await page.goto('/risk-radar');
  await page
    .getByRole('button', { name: 'Provider clusters', exact: true })
    .click();
  const inspect = page
    .getByRole('button', { name: 'Inspect provider sources', exact: true })
    .first();
  await inspect.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('registration unverified');
  const href = await dialog
    .getByRole('link', { name: 'Inspect claim evidence' })
    .first()
    .getAttribute('href');
  const claimId = new URL(href!, 'http://127.0.0.1:3100').searchParams.get(
    'claim',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(inspect).toBeFocused();
  await page.goto(href!);
  await expect(
    page.getByRole('heading', {
      name: `${claimId} · Synthetic example`,
      exact: true,
    }),
  ).toBeVisible();
  const selector = page.getByLabel('Choose sample case', { exact: true });
  const next = await selector.locator('option').last().getAttribute('value');
  await selector.selectOption(next!);
  await expect(page).toHaveURL(
    new RegExp(`claim=${encodeURIComponent(next!)}`),
  );
  await page.reload();
  await expect(selector).toHaveValue(next!);
});

test('independent document review enables a dispatch manifest but no provider delivery', async ({
  page,
}) => {
  const title = `Synthetic board pack ${crypto.randomUUID()}`;
  await login(page);
  await page.goto('/document-studio');
  await page.getByLabel('Draft title', { exact: true }).fill(title);
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Draft saved');
  const download = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download draft PDF', exact: true })
    .click();
  expect((await download).suggestedFilename()).toMatch(
    /^sample-draft-.*\.pdf$/,
  );
  await page
    .getByRole('button', { name: 'Submit for review', exact: true })
    .click();
  await page
    .getByLabel('Reviewer reason', { exact: true })
    .fill('I cannot approve my own drafted content.');
  await page
    .getByRole('button', { name: 'Record content review', exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText('different person');
  await login(page, 'synthetic-reviewer@example.invalid');
  await page.goto('/document-studio');
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await page
    .getByLabel('Reviewer reason', { exact: true })
    .fill(
      'Reviewed the sample source references and approved this wording only.',
    );
  await page
    .getByRole('button', { name: 'Record content review', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText(
    'Content review recorded',
  );
  await page.goto('/dispatch');
  await page
    .getByLabel('Source reference', { exact: true })
    .selectOption({ label: `${title} · reviewed content` });
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Draft saved');
  await page
    .getByRole('button', { name: 'Check dispatch readiness', exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText(
    'Nothing was sent or paid',
  );
});

for (const width of [390, 1440]) {
  test(`new workspaces fit ${width}px in light and dark themes`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    for (const route of [
      '/inquiries',
      '/bank-reconciliation',
      '/finance',
      '/risk-radar',
    ]) {
      await page.goto(route);
      await expect(page.locator('.enterprise-operations')).toBeVisible();
      for (const theme of ['light', 'dark']) {
        if ((await page.locator('html').getAttribute('data-theme')) !== theme)
          await page.getByRole('button', { name: /Switch to .* mode/ }).click();
        const bounds = await page
          .locator('.enterprise-operations')
          .boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        await page.screenshot({
          path: testInfo.outputPath(`${route.slice(1)}-${width}-${theme}.png`),
          fullPage: false,
          animations: 'disabled',
        });
      }
    }
  });
}

test('retry after a lost save response reuses the request key and creates only one draft', async ({
  page,
}) => {
  await page.goto('/inquiries');
  const title = `Synthetic lost-response ${crypto.randomUUID()}`;
  await page.getByLabel('Draft title', { exact: true }).fill(title);
  let dropped = false;
  const keys: string[] = [];
  await page.route('**/api/enterprise/drafts', async (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    if (!dropped) {
      dropped = true;
      await route.fetch();
      await route.abort('failed');
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('outcome unknown');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Draft saved');
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  const count = await page.evaluate(
    async (title) =>
      (await (await fetch('/api/enterprise/state')).json()).drafts.filter(
        (draft: { title: string }) => draft.title === title,
      ).length,
    title,
  );
  expect(count).toBe(1);
});
