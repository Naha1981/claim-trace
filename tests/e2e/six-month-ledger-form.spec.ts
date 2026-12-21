// Synthetic UI response fixtures only. No bank, trusted approval, server storage
// or tenant-isolation acceptance; exercises real forms/navigation/browser storage.
import {test,expect,type Page,type Locator} from '@playwright/test';
import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });
import {analyseRows} from '../../src/lib/engine/leakageEngine';
import {buildSixMonthReview,type Decisions} from '../../src/lib/engine/sixMonthReview';
import type {LedgerEvent} from '../../src/lib/engine/claimLedger';
const file='synthetic-six-month-claims.csv';
const key=(name=file)=>'claimtrace-six-month-ledger:'+name;
const dkey=(name=file)=>'claimtrace-six-month-decisions:'+name;
const decisions:Decisions={'SYN-PAID':{outcome:'duplicate_payment',action:'reject',rationale:'SYN original source reviewed',decided_at:'2026-11-01T00:00:00Z'}};
function payload(name=file){const rows=[{claim_ref:'SYN-PAID',insured_id:'SYN-LIFE',status:'paid',amount_zar:'1000',claim_date:'2026-11-02',policy_inception_date:'2026-11-01'}];return{file_name:name,synthetic:true,...analyseRows(rows),review:buildSixMonthReview(rows,{synthetic:true})};}
const initiation=(id:string,amount=100):LedgerEvent=>({id,claim_ref:'SYN-PAID',type:'recovery_initiated',amount_zar:amount,evidence:'SYN demand record',recorded_by:'SYN reviewer',at:'2026-11-01T01:00:00Z'});
async function seed(page:Page,events:LedgerEvent[]=[],name=file){await page.addInitScript(({ek,dk,events,decisions})=>{if(localStorage.getItem(ek)===null)localStorage.setItem(ek,JSON.stringify(events));if(localStorage.getItem(dk)===null)localStorage.setItem(dk,JSON.stringify(decisions));},{ek:key(name),dk:dkey(name),events,decisions});}
async function open(page:Page){await page.goto('/leakage',{waitUntil:'domcontentloaded'});await page.locator('button').filter({hasText:/^Load synthetic six-month book$/}).click();const panel=page.getByRole('region',{name:'Six-month claims review',exact:true});await expect(panel).toBeVisible();return panel;}
async function fill(panel:Locator,type:string,amount:string,ref?:string){await panel.getByLabel('Claim reference for the event',{exact:true}).fill('SYN-PAID');await panel.getByLabel('Event type',{exact:true}).selectOption(type);await panel.getByLabel('Event amount',{exact:true}).fill(amount);await panel.getByLabel('Event evidence',{exact:true}).fill('SYN original source record');await panel.getByLabel('Event recorded by',{exact:true}).fill('SYN reviewer');if(ref!==undefined)await panel.getByLabel('Event transaction reference',{exact:true}).fill(ref);}
async function stored(page:Page,name=file){return page.evaluate(k=>localStorage.getItem(k),key(name));}

test('scan records source refs and complete chain persists into the manager view and back',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await seed(page);await page.route('**/api/leakage/six-month-demo',route=>route.fulfill({json:payload()}));const panel=await open(page);
 await fill(panel,'recovery_initiated','100');await panel.getByRole('button',{name:'Record event',exact:true}).click();await expect(panel.getByTestId('event-msg')).toHaveText('Event recorded.');
 for(const [type,amount,ref]of [['cash_received','60','SYN-RECEIPT:001'],['bank_reconciled','40','SYN-BANK:LINE-01']]){await fill(panel,type,amount,ref);await expect(panel.getByLabel('Event transaction reference',{exact:true})).toHaveAttribute('required','');await panel.getByRole('button',{name:'Record event',exact:true}).click();await expect(panel.getByTestId('event-msg')).toHaveText('Event recorded.');await expect(panel.getByLabel('Event transaction reference',{exact:true})).toHaveValue('');}
 const original=await stored(page);const events=JSON.parse(original!);expect(events).toHaveLength(3);expect(events[1].transaction_ref).toBe('SYN-RECEIPT:001');expect(events[2].transaction_ref).toBe('SYN-BANK:LINE-01');await expect(panel.getByTestId('event-table')).toContainText('SYN-BANK:LINE-01');
 await page.goto('/manager',{waitUntil:'domcontentloaded'});await page.getByRole('navigation',{name:'Manager areas'}).getByRole('button',{name:'Recovery and Financial Impact',exact:true}).click();await expect(page.getByTestId('event-table')).toContainText('SYN-RECEIPT:001');await expect(page.getByTestId('event-table')).toContainText('SYN-BANK:LINE-01');await expect(page.getByTestId('creditable')).toContainText('40');expect(await stored(page)).toBe(original);
 const again=await open(page);await expect(again.getByTestId('event-table').locator('tbody tr')).toHaveCount(3);expect(await stored(page)).toBe(original);expect(errors).toEqual([]);
});
test('native required validation and replay refusal retain existing receipts instead of guessing or rebooking',async({page})=>{
 await seed(page,[initiation('SYN-init')]);await page.route('**/api/leakage/six-month-demo',route=>route.fulfill({json:payload()}));const panel=await open(page);const original=await stored(page);
 await fill(panel,'cash_received','30','');await panel.getByRole('button',{name:'Record event',exact:true}).click();expect(await panel.getByLabel('Event transaction reference',{exact:true}).evaluate(el=>(el as HTMLInputElement).validity.valueMissing)).toBe(true);expect(await stored(page)).toBe(original);
 await panel.getByLabel('Event transaction reference',{exact:true}).fill('unscoped-receipt');await panel.getByRole('button',{name:'Record event',exact:true}).click();await expect(panel.getByTestId('event-msg')).toContainText('source-namespaced');expect(await stored(page)).toBe(original);
 await panel.getByLabel('Event transaction reference',{exact:true}).fill('SYN-RECEIPT:001');await panel.getByRole('button',{name:'Record event',exact:true}).click();await expect(panel.getByTestId('event-msg')).toHaveText('Event recorded.');const after=await stored(page);await fill(panel,'cash_received','30','SYN-RECEIPT:001');await panel.getByRole('button',{name:'Record event',exact:true}).click();await expect(panel.getByTestId('event-msg')).toContainText('already recorded');expect(await stored(page)).toBe(after);
});
test('file-name change resets draft and loads only the matching retained ledger despite overlapping claim refs',async({page})=>{
 await seed(page,[initiation('SYN-A-init',100)],'SYN-A.csv');await seed(page,[initiation('SYN-B-init',200)],'SYN-B.csv');let calls=0;await page.route('**/api/leakage/six-month-demo',route=>route.fulfill({json:payload(++calls===1?'SYN-A.csv':'SYN-B.csv')}));const panel=await open(page);const original=await stored(page,'SYN-A.csv');await fill(panel,'cash_received','20','SYN-A:unsaved');await page.locator('button').filter({hasText:/^Load synthetic six-month book$/}).click();await expect(panel).toContainText('SYN-B.csv');await expect(panel.getByLabel('Event amount',{exact:true})).toHaveValue('');await expect(panel.getByLabel('Event transaction reference',{exact:true})).toHaveValue('');await expect(panel.getByTestId('event-table')).toContainText('200');await fill(panel,'cash_received','60','SYN-B:receipt');await panel.getByRole('button',{name:'Record event',exact:true}).click();await expect(panel.getByTestId('event-msg')).toHaveText('Event recorded.');expect(await stored(page,'SYN-A.csv')).toBe(original);const b=JSON.parse((await stored(page,'SYN-B.csv'))!);expect(b).toHaveLength(2);expect(b[0].id).toBe('SYN-B-init');expect(b[1].transaction_ref).toBe('SYN-B:receipt');
});

async function storageFaultFixture(page:Page,initialFault:'ok'|'read'){
 await page.addInitScript(({ek,dk,events,decisions,initialFault})=>{
  const control=window as unknown as {__SYN_LEDGER_FAULT:string;__SYN_LEDGER_WRITES:number};const get=Storage.prototype.getItem,set=Storage.prototype.setItem;
  if(get.call(localStorage,ek)===null)set.call(localStorage,ek,JSON.stringify(events));if(get.call(localStorage,dk)===null)set.call(localStorage,dk,JSON.stringify(decisions));control.__SYN_LEDGER_FAULT=initialFault;control.__SYN_LEDGER_WRITES=0;
  Storage.prototype.getItem=function(k){if(k===ek&&control.__SYN_LEDGER_FAULT==='read')throw Error('SYN-private-storage-read-detail');return get.call(this,k);};
  Storage.prototype.setItem=function(k,v){if(k===ek){control.__SYN_LEDGER_WRITES++;if(control.__SYN_LEDGER_FAULT==='quota')throw new DOMException('SYN-private-quota-detail','QuotaExceededError');}return set.call(this,k,v);};
 },{ek:key(),dk:dkey(),events:[initiation('SYN-init')],decisions,initialFault});
 await page.route('**/api/leakage/six-month-demo',route=>route.fulfill({json:payload()}));
}
async function moneyScreen(page:Page,area:'scan'|'manager'){
 if(area==='scan')return open(page);
 await page.goto('/manager',{waitUntil:'domcontentloaded'});await page.getByRole('navigation',{name:'Manager areas'}).getByRole('button',{name:'Recovery and Financial Impact',exact:true}).click();return page.locator('.mw-app.embed');
}
for(const area of ['scan','manager'] as const){
 test(`${area} ledger write failure keeps draft and acknowledged money, blocks retries, and can be reconciled on reload`,async({page})=>{
  await storageFaultFixture(page,'ok');const panel=await moneyScreen(page,area);const original=await stored(page);if(area==='scan')await fill(panel,'cash_received','30','SYN-RECEIPT:001');else{for(const[label,value]of [['Claim reference','SYN-PAID'],['Amount','30'],['Transaction reference','SYN-RECEIPT:001'],['Evidence','SYN original receipt'],['Recorded by','SYN reviewer']])await panel.getByLabel(label,{exact:true}).fill(value);await panel.getByLabel('Step',{exact:true}).selectOption('cash_received');}
  await page.evaluate(()=>{(window as unknown as {__SYN_LEDGER_FAULT:string}).__SYN_LEDGER_FAULT='quota';});const record=panel.getByRole('button',{name:area==='scan'?'Record event':'Record',exact:true});await record.click();await expect(panel.getByTestId('ledger-storage-error')).toContainText('save could not be verified');await expect(record).toBeDisabled();await expect(panel.getByLabel(area==='scan'?'Event amount':'Amount',{exact:true})).toHaveValue('30');await expect(panel.getByLabel(area==='scan'?'Event transaction reference':'Transaction reference',{exact:true})).toHaveValue('SYN-RECEIPT:001');await expect(panel.getByTestId('event-table').locator('tbody tr')).toHaveCount(1);expect(await stored(page)).toBe(original);await expect(panel).not.toContainText('SYN-private');
  await page.evaluate(()=>{(window as unknown as {__SYN_LEDGER_FAULT:string}).__SYN_LEDGER_FAULT='ok';});await expect(record).toBeDisabled();expect(await page.evaluate(()=>(window as unknown as {__SYN_LEDGER_WRITES:number}).__SYN_LEDGER_WRITES)).toBe(1);const afterReload=await moneyScreen(page,area);await expect(afterReload.getByTestId('ledger-storage-error')).toHaveCount(0);expect(await stored(page)).toBe(original);await expect(afterReload.getByRole('button',{name:area==='scan'?'Record event':'Record',exact:true})).toBeEnabled();
 });
 test(`${area} denied ledger read cannot turn retained records into an editable empty book`,async({page})=>{
  await storageFaultFixture(page,'read');const panel=await moneyScreen(page,area);await expect(panel.getByTestId('ledger-storage-error')).toContainText('could not be read');await expect(panel.getByRole('button',{name:area==='scan'?'Record event':'Record',exact:true})).toBeDisabled();await expect(panel).not.toContainText('SYN-private');expect(await page.evaluate(()=>(window as unknown as {__SYN_LEDGER_WRITES:number}).__SYN_LEDGER_WRITES)).toBe(0);await page.evaluate(()=>{(window as unknown as {__SYN_LEDGER_FAULT:string}).__SYN_LEDGER_FAULT='ok';});expect(JSON.parse((await stored(page))!)).toEqual([initiation('SYN-init')]);
 });
}
