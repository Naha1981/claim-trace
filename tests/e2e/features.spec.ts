import { test, expect } from '@playwright/test';
import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

test('claim shows the extra checks and each opens', async ({ page }) => {
  await page.goto('/manager',{waitUntil:'domcontentloaded'});
  // 701ac3a merged Manager into the Value role view; the redesign moved that board to /executive.
  await expect(page).toHaveURL(/\/executive$/);
  await expect(page.getByRole('tab', { name: 'Claims manager', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading',{name:'Six-month book', exact: true})).toBeVisible({timeout:30000});
  await page.getByRole('button',{name:/^Claims Intelligence/}).click();
  await page.locator('.mw-rows li > button').first().click();
  await expect(page.getByTestId('claim-checks')).toBeVisible();
  await page.getByRole('button',{name:'SIM swap and RICA check (sample)'}).click();
  await expect(page.getByText('SAMPLE - NOT A LIVE TELCO CHECK')).toBeVisible({timeout:20000});
});
test('RICA and SIM swap: sample, human decision, missing data is not a clean check', async ({ page }) => {
  await page.goto('/sim-rica',{waitUntil:'domcontentloaded'});
  await expect(page.getByText('SAMPLE - NOT A LIVE TELCO CHECK')).toBeVisible({timeout:30000});
  await expect(page.getByText('Evidence timeline and innocent explanations')).toBeVisible();
  await page.locator('main select').first().selectOption({index:2});
  await expect(page.getByText('Missing telco data is unknown, never a clean check.')).toBeVisible();
});
test('map and building check and address check load', async ({ page }) => {
  await page.goto('/map-check',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Address check', exact: true})).toBeVisible({timeout:30000});
  await page.getByPlaceholder('Street address to verify').fill('Johannesburg City Hall, Johannesburg');
  await page.getByRole('button',{name:'Verify address'}).click();
  await expect(page.getByText(/building footprint/i).first()).toBeVisible({timeout:40000});
  await expect(page.locator('a[href*="google"]')).toHaveCount(0);
  await page.goto('/address-verification',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Address check'})).toBeVisible({timeout:30000});
});
test('voice command: checks then opens a tool', async ({ page }) => {
  await page.goto('/voice',{waitUntil:'domcontentloaded'});
  await expect(page.getByText('Speak the command')).toBeVisible({timeout:30000});
  await page.getByLabel(/Your command/i).fill('open claims');
  await page.getByRole('button',{name:'Check command'}).click();
  await page.getByRole('link',{name:/^Open /}).first().click();
  await expect(page).toHaveURL(/\/claims/,{timeout:20000});
});
test('AI group chat: named specialists answer from the fictional case', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/ai-chat',{waitUntil:'domcontentloaded'});
  await expect(page.getByText('One question, several bots answer')).toBeVisible({timeout:30000});
  await page.getByRole('region',{name:'Group room'}).getByRole('checkbox').check();
  await page.getByLabel('Your fictional question to the room').fill('What should a reviewer check on this fictional claim?');
  await page.getByRole('button',{name:/Send to the room/}).click();
  await expect(page.getByText('Claims SLA & Completeness Coordinator').nth(1)).toBeVisible({timeout:60000});
  await expect(page.getByText(/for human review/).first()).toBeVisible();
});
test('phone width: new pages have no sideways scroll', async ({ browser }) => {
  const ctx=await browser.newContext({viewport:{width:390,height:800}});const page=await ctx.newPage();
  for (const r of ['/sim-rica','/map-check','/ai-chat','/voice']) {
    await page.goto(r,{waitUntil:'domcontentloaded'});await page.waitForTimeout(3500);
    const sw=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
    expect(sw,r).toBeLessThanOrEqual(1);
  }
  await ctx.close();
});
