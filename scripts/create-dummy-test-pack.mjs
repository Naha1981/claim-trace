#!/usr/bin/env node
// Generates only fictional local files. No network, credentials or runtime store access.
import fs from 'node:fs/promises';
import path from 'node:path';
import {jsPDF} from 'jspdf';
import ExcelJS from 'exceljs';
import AdmZip from 'adm-zip';

const root=path.resolve('.cache/dummy-document-pack');
await fs.mkdir(root,{recursive:true});
const headers=['claim_ref','policy_ref','insured_id','insured_name','beneficiary_name','bank_account','amount_zar','claim_date','policy_inception_date','status','document_hash','household'];
const rows=[
 ['SYN-TEST-001','SYN-POL-001','SYN-PERSON-A','Fictional Person Alpha','Fictional Beneficiary Alpha','SYN-NOT-A-BANK-A',25000,'2026-06-10','2020-01-01','paid','SYN-DOC-A','SYN-HOME-A'],
 ['SYN-TEST-002','SYN-POL-002','SYN-PERSON-B','Fictional Person Bravo','Fictional Beneficiary Bravo','SYN-NOT-A-BANK-B',18000,'2026-07-12','2020-02-01','paid','SYN-DOC-B','SYN-HOME-B'],
 ['SYN-TEST-003','SYN-POL-003','SYN-PERSON-C','Fictional Person Charlie','Fictional Beneficiary Charlie','SYN-NOT-A-BANK-C',30000,'2026-08-15','2019-03-01','paid','SYN-DOC-C','SYN-HOME-C'],
 ['SYN-TEST-003','SYN-POL-003','SYN-PERSON-C','Fictional Person Charlie','Fictional Beneficiary Charlie','SYN-NOT-A-BANK-C',30000,'2026-08-15','2019-03-01','paid','SYN-DOC-C','SYN-HOME-C'],
 ['SYN-TEST-004','SYN-POL-004','SYN-PERSON-D','Fictional Person Delta','Fictional Beneficiary Delta','SYN-NOT-A-BANK-D',12000,'2026-09-02','2026-08-20','pending','SYN-DOC-D','SYN-HOME-D'],
 ['SYN-TEST-005','SYN-POL-005','SYN-PERSON-E','Fictional Person Echo','Fictional Beneficiary Echo','SYN-NOT-A-BANK-E',9000,'2026-10-05','2018-01-01','unknown','SYN-DOC-E','SYN-HOME-E'],
];
const csv=data=>data.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n';
await fs.writeFile(path.join(root,'SYNTHETIC-claims.csv'),csv([headers,...rows]));
await fs.writeFile(path.join(root,'SYNTHETIC-missing-amount.csv'),csv([headers,...rows.slice(0,2).map((r,i)=>r.map((v,j)=>i===1&&j===6?'':v))]));
await fs.writeFile(path.join(root,'SYNTHETIC-no-claim-column.csv'),'unrecognised_column,other_column\r\nSYN-NOT-A-CLAIM,fictional\r\n');
const workbook=new ExcelJS.Workbook();
const sheet=workbook.addWorksheet('SYNTHETIC ONLY');sheet.addRow(headers);rows.forEach(r=>sheet.addRow(r));
await workbook.xlsx.writeFile(path.join(root,'SYNTHETIC-claims.xlsx'));
const pdf=new jsPDF();pdf.setFontSize(14);pdf.text('SYNTHETIC TEST ONLY - NOT AN INSURER RECORD',12,18);
pdf.setFontSize(10);pdf.text('Fictional claims table for text-layer PDF intake testing.',12,28);
pdf.setFont('courier');pdf.text('claim_ref | amount_zar | claim_date | status',12,42);
for(let i=0;i<2;i++)pdf.text(`${rows[i][0]} | ${rows[i][6]} | ${rows[i][7]} | ${rows[i][9]}`,12,52+i*10);
await fs.writeFile(path.join(root,'SYNTHETIC-claims-table.pdf'),Buffer.from(pdf.output('arraybuffer')));
await fs.copyFile('docs/delivery/DUMMY-DOCUMENT-TESTING.md',path.join(root,'START-HERE.md'));
const zip=new AdmZip();for(const name of (await fs.readdir(root)).sort())zip.addLocalFile(path.join(root,name));
const output=path.resolve('.cache/claimtrace-dummy-documents.zip');zip.writeZip(output);
// Publish the deliberately fictional fixture copies for the in-app download page.
const publicRoot=path.resolve('public/samples/dummy-testing');
await fs.mkdir(publicRoot,{recursive:true});
for(const name of await fs.readdir(root)) if(name.startsWith('SYNTHETIC-')) await fs.copyFile(path.join(root,name),path.join(publicRoot,name));
await fs.copyFile(output,path.join(publicRoot,'claimtrace-dummy-documents.zip'));
console.log(output);
