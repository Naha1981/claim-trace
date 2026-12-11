// Pseudonymise a claims CSV on your own machine before a ClaimTrace test run.
//   npx tsx scripts/pseudonymise-claims.mts claims.csv claims-pseudonymised.csv
// Use the same key for several monthly files so links across files survive:
//   CT_PSEUDONYM_KEY=<64 hex characters> npx tsx scripts/pseudonymise-claims.mts in.csv out.csv
// The key is never written to disk by this script. Keep it, or lose the link
// between pseudonyms and real values for good. For test runs only.
import fs from 'node:fs';
import { ingestCsvText } from '../src/lib/engine/claimsFileIngest';
import { parseCsv } from '../src/lib/engine/leakageEngine';
import { newPseudonymKey, pseudonymiseRows, rowsToCsv } from '../src/lib/engine/pseudonymise';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('Usage: npx tsx scripts/pseudonymise-claims.mts <claims.csv> <output.csv>');
  process.exit(2);
}
if (fs.existsSync(output)) {
  console.error(`${output} already exists. Choose a new output file.`);
  process.exit(2);
}
const key = process.env.CT_PSEUDONYM_KEY || newPseudonymKey();
const { rows, report: ingest } = ingestCsvText(fs.readFileSync(input, 'utf8'), input, parseCsv);
const { rows: masked, report } = pseudonymiseRows(rows, key);
fs.writeFileSync(output, rowsToCsv(masked));
console.log(`Wrote ${masked.length} claims to ${output}.`);
console.log(`Columns read: ${ingest.columns_mapped.map((m) => `${m.from} -> ${m.to}`).join(', ')}`);
if (ingest.columns_ignored.length) console.log(`Not used (left out of the output): ${ingest.columns_ignored.join(', ')}`);
console.log(`Replaced: ${Object.entries(report.replaced).map(([c, n]) => `${c} ${n}`).join(', ')}`);
console.log(`Kept: ${report.kept.join(', ')}`);
console.log(`Key fingerprint: ${report.key_fingerprint}${process.env.CT_PSEUDONYM_KEY ? ' (your key)' : ' (random key, now discarded)'}`);
console.log(report.note);
