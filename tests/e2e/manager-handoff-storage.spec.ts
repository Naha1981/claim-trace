// Fictional UI fault injection only: not colleague delivery or trusted workflow.
import{test,expect,type Page}from'@playwright/test';
import { openSampleWorkspace } from './helpers';

import{analyseRows}from'../../src/lib/engine/leakageEngine';
import{buildSixMonthReview}from'../../src/lib/engine/sixMonthReview';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });
const hk='claimtrace-manager-handoffs';
const retained=[{claim_ref:'SYN-OLD',note:'SYN retained original note',at:'2026-11-01T00:00:00Z'}];
async function open(page:Page,mode='ok',raw=JSON.stringify(retained)){
 await page.addInitScript(({hk,mode,raw})=>{
  const get=Storage.prototype.getItem,set=Storage.prototype.setItem;
  set.call(localStorage,hk,raw);
  const s=window as unknown as{__SYN_HANDOFF_FAULT:string;__SYN_HANDOFF_WRITES:number};s.__SYN_HANDOFF_FAULT=mode;s.__SYN_HANDOFF_WRITES=0;
  Storage.prototype.getItem=function(k){if(k===hk&&s.__SYN_HANDOFF_FAULT==='read')throw Error('SYN-private-read');return get.call(this,k);};
  Storage.prototype.setItem=function(k,v){if(k===hk){s.__SYN_HANDOFF_WRITES++;if(s.__SYN_HANDOFF_FAULT==='quota')throw Error('SYN-private-quota');if(s.__SYN_HANDOFF_FAULT==='drop')return;if(s.__SYN_HANDOFF_FAULT==='uncertain'){set.call(this,k,v);s.__SYN_HANDOFF_FAULT='read';return;}}return set.call(this,k,v);};
 },{hk,mode,raw});
 const rows=['SYN-A','SYN-B'].map((claim_ref,i)=>({claim_ref,insured_id:'SYN-life-'+i,status:i?'pending':'paid',amount_zar:'100',claim_date:'2026-11-02',policy_inception_date:'2026-11-01'}));
 await page.route('**/api/leakage/six-month-demo',r=>r.fulfill({json:{file_name:'synthetic-six-month-claims.csv',synthetic:true,...analyseRows(rows),review:buildSixMonthReview(rows,{synthetic:true})}}));
 await page.goto('/manager',{waitUntil:'domcontentloaded'});const nav=page.getByRole('navigation',{name:'Manager areas'});await nav.getByRole('button',{name:/^Investigations/}).click();const panel=page.locator('.mw-app.embed');await expect(panel.getByLabel('Reason for SYN-A',{exact:true})).toBeVisible();return{panel,nav};
}
async function draft(page:Page){await page.getByLabel('Note for the colleague',{exact:true}).fill('SYN objective check for A only');await page.getByRole('checkbox',{name:'I checked this claim and want a colleague to review it.'}).check();}
for(const mode of['quota','drop','uncertain'])test(`manager ${mode} handoff save keeps note and acknowledged list and blocks retry`,async({page})=>{
 const{panel,nav}=await open(page,mode);await draft(page);await panel.getByRole('button',{name:'Hand off',exact:true}).click();await expect(panel.getByLabel('Note for the colleague',{exact:true})).toHaveValue('SYN objective check for A only');await expect(panel.getByTestId('handoff-storage-error')).toContainText('save could not be verified');await expect(panel.getByTestId('handoff-list').locator('li')).toHaveCount(1);await expect(panel.getByTestId('handoff-msg')).not.toContainText('record saved');await expect(panel).not.toContainText('SYN-private');await expect(panel.getByRole('button',{name:'Hand off',exact:true})).toBeDisabled();
 await page.evaluate(()=>{(window as unknown as{__SYN_HANDOFF_FAULT:string}).__SYN_HANDOFF_FAULT='ok';});const saved=JSON.parse((await page.evaluate(k=>localStorage.getItem(k),hk))!);expect(saved).toHaveLength(mode==='uncertain'?2:1);expect(await page.evaluate(()=>(window as unknown as{__SYN_HANDOFF_WRITES:number}).__SYN_HANDOFF_WRITES)).toBe(1);
 await nav.getByRole('button',{name:'Governance and Evidence',exact:true}).click();await expect(panel.getByTestId('decision-log').locator('li')).toHaveCount(1);await nav.getByRole('button',{name:/^Investigations/}).click();await expect(panel.getByRole('button',{name:'Hand off',exact:true})).toBeDisabled();
});
for(const mode of['read','malformed'])test(`manager ${mode} handoff read is not editable empty history`,async({page})=>{
 const raw=mode==='malformed'?'[{"claim_ref":"SYN-A","note":7,"at":"SYN"}]':JSON.stringify(retained);const{panel}=await open(page,mode,raw);await expect(panel.getByTestId('handoff-storage-error')).toContainText('could not be read');await draft(page);await expect(panel.getByRole('button',{name:'Hand off',exact:true})).toBeDisabled();await expect(panel).not.toContainText('SYN-private');await page.evaluate(()=>{(window as unknown as{__SYN_HANDOFF_FAULT:string}).__SYN_HANDOFF_FAULT='ok';});expect(await page.evaluate(k=>localStorage.getItem(k),hk)).toBe(raw);expect(await page.evaluate(()=>(window as unknown as{__SYN_HANDOFF_WRITES:number}).__SYN_HANDOFF_WRITES)).toBe(0);
});
test('manager acknowledges local handoff without changing decisions or claiming colleague delivery',async({page})=>{
 const{panel,nav}=await open(page);await draft(page);await panel.getByRole('button',{name:'Hand off',exact:true}).click();await expect(panel.getByTestId('handoff-msg')).toContainText('Local handoff record saved');await expect(panel.getByTestId('handoff-msg')).toContainText('No colleague was notified');await expect(panel.getByLabel('Note for the colleague',{exact:true})).toHaveValue('');await expect(panel.getByTestId('handoff-list').locator('li')).toHaveCount(2);await expect(panel.getByLabel('Reason for SYN-A',{exact:true})).toHaveValue('');const saved=JSON.parse((await page.evaluate(k=>localStorage.getItem(k),hk))!);expect(saved[0]).toEqual(retained[0]);expect(saved[1].claim_ref).toBe('SYN-A');expect(saved[1].note).toBe('SYN objective check for A only');await nav.getByRole('button',{name:'Governance and Evidence',exact:true}).click();await expect(panel.getByTestId('decision-log')).toContainText('Local handoff record');
});
test('manager handoff note and confirmation reset on manual claim selection',async({page})=>{
 const{panel}=await open(page);await draft(page);await panel.getByRole('button',{name:'Open SYN-B',exact:true}).click();await expect(panel.getByLabel('Note for the colleague',{exact:true})).toHaveValue('');await expect(panel.getByRole('button',{name:'Hand off',exact:true})).toBeDisabled();expect(await page.evaluate(()=>(window as unknown as{__SYN_HANDOFF_WRITES:number}).__SYN_HANDOFF_WRITES)).toBe(0);
});
test('manager automatic decision queue advancement cannot reuse prior handoff note or confirmation',async({page})=>{
 const{panel}=await open(page);await draft(page);await panel.getByLabel('Reason for SYN-A',{exact:true}).fill('SYN objective record checked for A');await panel.getByRole('button',{name:'Save decision',exact:true}).click();await expect(panel.getByLabel('Reason for SYN-B',{exact:true})).toBeVisible();await expect(panel.getByLabel('Note for the colleague',{exact:true})).toHaveValue('');await expect(panel.getByRole('button',{name:'Hand off',exact:true})).toBeDisabled();expect(await page.evaluate(()=>(window as unknown as{__SYN_HANDOFF_WRITES:number}).__SYN_HANDOFF_WRITES)).toBe(0);
});
