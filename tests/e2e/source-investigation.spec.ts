import {test,expect}from '@playwright/test';
import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// Sources sit in the selected claim's "Sources" tab; the panel now uses the app's light card and ink colour.
const region=(page:any)=>page.getByRole('region',{name:'Source-connected claim investigation',exact:true});
test('real backend selected claim sources, rules-only disclosure, recorded relationships and recovery without agent mutation',async({page})=>{
 await page.goto('/claims');await page.getByRole('tab',{name:'Sources',exact:true}).click();const ui=region(page);await expect(ui).toBeVisible();const writes:string[]=[];page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(new URL(r.url()).pathname);});
 await ui.getByLabel('What should this investigation view focus on?').fill('explain why, compare documents, show network and recover money');
 await ui.getByRole('button',{name:'Load sources and assemble view'}).click();await expect(ui.getByRole('status')).toContainText('Rules-only — no AI call');await expect(ui.locator('[data-source-panel]')).toHaveCount(5);
 await expect(ui.locator('h4').first()).toHaveCSS('color','rgb(23, 32, 58)');await expect(ui).toContainText('Snapshot SHA-256:');await expect(ui).toContainText('exact-claim evidence record(s)');await expect(ui).toContainText('Calibrated confidence: not established');await expect(ui).toContainText('not inferred personal');await expect(ui).toContainText('No aggregate or recognition is calculated');
 expect(writes).toEqual([expect.stringMatching(/^\/api\/claims\/[^/]+\/investigation-surface$/)]);
 await page.getByLabel('Choose sample claim',{exact:true}).selectOption({index:1});await expect(ui.getByRole('status')).toHaveCount(0);await expect(ui.locator('[data-source-panel]')).toHaveCount(0);
 await ui.getByRole('button',{name:'Load sources and assemble view'}).click();await expect(ui.getByRole('status')).toContainText('Rules-only');await expect(ui).toContainText('Snapshot SHA-256:');
});
test('source-connected view fits phone and desktop, session change clears sources and blocks stale read',async({page})=>{
 for(const width of [390,1440]){await page.setViewportSize({width,height:950});await page.goto('/claims');await page.getByRole('tab',{name:'Sources',exact:true}).click();const ui=region(page);await ui.getByRole('button',{name:'Load sources and assemble view'}).click();await expect(ui.getByRole('status')).toContainText('Rules-only');expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);await ui.getByRole('button',{name:'Show every source panel'}).focus();await page.keyboard.press('Enter');await expect(ui.locator('[data-source-panel]')).toHaveCount(5);await page.evaluate(()=>window.dispatchEvent(new Event('claimtrace-auth-changed')));await expect(ui.getByRole('alert')).toContainText('Session or workspace changed');await expect(ui.locator('[data-source-panel]')).toHaveCount(0);}
});
test('source comparison uses two cited stored summaries, no HTML or original-verification claim',async({page})=>{
 // Synthetic projection fixture exercises the browser comparison UI; this test
 // is not evidence that the seeded backend has two documents for this claim.
 const fixture=await import('../fixtures/claimInvestigation');await page.route('**/api/claims/*/investigation-surface',async route=>{const b=route.request().postDataJSON(),s=fixture.sourceSnapshot(),id=new URL(route.request().url()).pathname.split('/')[3];s.claims_preview[0].claim_id=id;s.evidence_items.forEach((e:any)=>e.case_ref=id);s.recovery_cases.forEach((r:any)=>r.claim_ref=id);const reply=fixture.sourceReply(b,s);reply.sources.evidence[0].content_summary='<img src=x onerror=alert(1)>\nAmount: 100';await route.fulfill({json:reply});});
 await page.goto('/claims');await page.getByRole('tab',{name:'Sources',exact:true}).click();const ui=region(page);await ui.getByRole('button',{name:'Load sources and assemble view'}).click();const panel=ui.locator('[data-source-panel="comparison"]');await expect(panel).toBeVisible();await panel.getByLabel('Summary A',{exact:true}).selectOption('SYN-E1');await panel.getByLabel('Summary B',{exact:true}).selectOption('SYN-E2');await expect(panel).toContainText('SYN-E1 ↔ SYN-E2');await expect(panel.locator('pre[data-different="true"]')).toHaveCount(2);await expect(panel.locator('pre[data-different="false"]')).toHaveCount(2);await expect(panel.locator('img,script,iframe')).toHaveCount(0);await expect(panel).toContainText('not original-document');
});
