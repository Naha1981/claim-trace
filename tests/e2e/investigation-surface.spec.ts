import {test,expect} from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

test('selected case assembles five read-only priorities and local request does not call an AI/command endpoint',async({page})=>{
 await page.goto('/value-evidence');await page.getByRole('button',{name:'Investigation team',exact:true}).click();
 await expect(page.getByRole('region',{name:'Investigation workspace'})).toHaveCount(0);
 await page.getByRole('group',{name:'Select a sample ledger entry'}).getByRole('button').first().click();
 const ui=page.getByRole('region',{name:'Investigation workspace'});await expect(ui.locator('[data-panel]')).toHaveCount(5);
 await expect(ui).toContainText('Local layout planner, not a live AI connection');await expect(ui).toContainText('Confidence is not established');
 const writes:string[]=[];page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.url());});
 await ui.getByLabel('What would you like to inspect?').fill('why flagged and compare documents');await ui.getByRole('button',{name:'Assemble view',exact:true}).click();
 await expect(ui.locator('[data-panel]')).toHaveCount(3);await expect(ui.locator('[data-panel="comparison"]')).toBeVisible();await expect(ui.locator('[data-panel="recovery"]')).toHaveCount(0);
 await expect(ui).toContainText('AI cannot reject claims or authorise payments');expect(writes).toEqual([]);
 await ui.getByRole('button',{name:'Document comparison',exact:true}).click();await expect(ui.locator('[data-panel]')).toHaveCount(2);
 await ui.getByRole('button',{name:'Open document intelligence →',exact:true}).click();await expect(page).toHaveURL(/\/document-intelligence$/);
});
test('A2UI layouts fit phone and desktop, do not fabricate comparison or graph facts',async({page})=>{
 for(const width of [390,1440]){
  await page.setViewportSize({width,height:950});await page.goto('/value-evidence');await page.getByRole('button',{name:'Investigation team',exact:true}).click();await page.getByRole('group',{name:'Select a sample ledger entry'}).getByRole('button').first().click();
  const ui=page.getByRole('region',{name:'Investigation workspace'});await expect(ui).toContainText('No discrepancy is claimed');await expect(ui).toContainText('No graph edge is fabricated');await expect(ui).toContainText('not actual recovered cash');
  await ui.getByRole('button',{name:'Show all panels',exact:true}).focus();await page.keyboard.press('Enter');await expect(ui.locator('[data-panel]')).toHaveCount(5);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 }
});
test('case/category/session changes remove the previously assembled surface',async({page})=>{
 await page.goto('/value-evidence');await page.getByRole('button',{name:'Investigation team',exact:true}).click();const entries=page.getByRole('group',{name:'Select a sample ledger entry'}).getByRole('button');await entries.first().click();
 const ui=page.getByRole('region',{name:'Investigation workspace'});await ui.getByRole('button',{name:'Recovery desk',exact:true}).click();await expect(ui.locator('[data-panel]')).toHaveCount(2);
 await entries.nth(1).click();await expect(ui.locator('[data-panel]')).toHaveCount(5);
 await page.getByLabel('Outcome type',{exact:true}).selectOption('not_an_outcome');await expect(ui).toHaveCount(0);
 await page.getByLabel('Outcome type',{exact:true}).selectOption('all');await entries.first().click();await expect(ui).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('claimtrace-auth-changed')));await expect(ui).toHaveCount(0);
});
