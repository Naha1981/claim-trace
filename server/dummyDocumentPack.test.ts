import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import AdmZip from 'adm-zip';
import {ingestCsvText} from '../src/lib/engine/claimsFileIngest';
import {analyseRows,parseCsv} from '../src/lib/engine/leakageEngine';
import {rowsFromXlsx} from './claimsFileParse';
import {documentToRows} from './documentClaimsParse';

test('dummy pack generator writes only fictional fixtures in owned output directories; CSV/XLSX/PDF parse and unknown value stays excluded',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'dummy-pack-'));
  try {
    fs.mkdirSync(path.join(root,'docs/delivery'),{recursive:true});fs.copyFileSync('docs/delivery/DUMMY-DOCUMENT-TESTING.md',path.join(root,'docs/delivery/DUMMY-DOCUMENT-TESTING.md'));
    const run=spawnSync(process.execPath,[path.resolve('scripts/create-dummy-test-pack.mjs')],{cwd:root,encoding:'utf8',timeout:20000});assert.equal(run.status,0,run.stderr);
    const archive=new AdmZip(path.join(root,'.cache/claimtrace-dummy-documents.zip'));
    const names=archive.getEntries().map(e=>e.entryName).sort();assert.deepEqual(names,['START-HERE.md','SYNTHETIC-claims-table.pdf','SYNTHETIC-claims.csv','SYNTHETIC-claims.xlsx','SYNTHETIC-missing-amount.csv','SYNTHETIC-no-claim-column.csv']);
    for(const name of names.filter(n=>n.startsWith('SYNTHETIC-')))assert.deepEqual(archive.readFile(name),fs.readFileSync(path.join(root,'public/samples/dummy-testing',name)));
    const source=archive.readAsText('SYNTHETIC-claims.csv');const {rows}=ingestCsvText(source,'SYNTHETIC-claims.csv',parseCsv);
    assert.equal(rows.length,6);assert(rows.every(r=>r.claim_ref.startsWith('SYN-')&&r.insured_id.startsWith('SYN-')&&r.bank_account.startsWith('SYN-NOT-A-BANK')));
    const analysis=analyseRows(rows);assert.equal(analysis.summary.paid_claims,4);assert.equal(analysis.summary.total_paid_zar,103000);assert.equal(analysis.summary.unknown_status_claims,1);assert.equal(analysis.summary.unknown_status_value_zar,9000);
    const excel=await rowsFromXlsx(archive.readFile('SYNTHETIC-claims.xlsx')!);const {ingestClaimRows}=await import('../src/lib/engine/claimsFileIngest');const sheet=ingestClaimRows(excel.headers,excel.rows,'SYN.xlsx');assert.deepEqual(analyseRows(sheet.rows).summary,analysis.summary);
    const pdf=await documentToRows(archive.readFile('SYNTHETIC-claims-table.pdf')!,'SYN.pdf');assert.equal(pdf.rows.length,2);assert.equal(pdf.kind,'pdf-text');
    const gap=ingestCsvText(archive.readAsText('SYNTHETIC-missing-amount.csv'),'SYN.csv',parseCsv);assert.equal(gap.report.rows_missing_amount,1);
    assert.throws(()=>ingestCsvText(archive.readAsText('SYNTHETIC-no-claim-column.csv'),'SYN.csv',parseCsv),/claim reference column/);
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});
test('dummy download page uses same-origin fixture links and does not promise the failed gateway or verified financial results',()=>{
  const html=fs.readFileSync('public/dummy-testing.html','utf8');assert(!html.includes('.e2b.app'));assert(html.includes('Sandbox not found'));assert(html.includes('not bank')||html.includes('verified payments'));assert(html.includes('Unknown status is neither paid nor pending'));
  for(const name of ['claimtrace-dummy-documents.zip','SYNTHETIC-claims.csv','SYNTHETIC-claims.xlsx','SYNTHETIC-claims-table.pdf'])assert(html.includes(`/samples/dummy-testing/${name}`));
});
