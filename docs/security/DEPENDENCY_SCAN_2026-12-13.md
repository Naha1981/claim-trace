# Dependency scan, 13 Dec 2026 (free, local)

This is not a penetration test. A pen test needs an outside tester and a paid engagement, which the "free until revenue" rule does not allow. What this build can run for free is below; the CI scanners (gitleaks, trufflehog, trivy, osv-scanner, semgrep) run on every pull request.

**Command:** `npm audit --omit=dev --json` (production packages only), run on branch `arena/d4ca1e25-claim-trace`.

**Result:** 8 findings: 0 critical, 2 high, 6 moderate. Every one comes through **exceljs 4** (the spreadsheet reader).

| Finding | Severity | Reachable in ClaimTrace? | Evidence |
|---|---|---|---|
| unzipper: Zip Slip (writes outside a folder while extracting) | high | No. ClaimTrace never extracts archives to disk. Uploaded spreadsheets are read in memory | `server/claimsFileParse.ts:33` `workbook.xlsx.load(buffer)`; same in `server/lookbackLabJob.ts` and `server/historicalAuditJobs.ts` |
| exceljs (via archiver, unzipper, uuid) | high | Only through the rows above and below | as above |
| uuid: buffer bounds in v3/v5/v6 when a buffer is passed | moderate | No. ClaimTrace calls `crypto.randomUUID`, not the uuid package | `grep -rn "from 'uuid'" src server` finds nothing |
| glob: absolute ignore pattern bypassed when the path has braces | moderate | No. glob is used only while exceljs writes files; no user path reaches it | exceljs internals |
| archiver, archiver-utils, zip-stream, rimraf | moderate | No. They come with glob above | exceljs internals |

**Fix offered by npm:** downgrade exceljs to 1.7.0 (2019). Not taken, because it is older and less maintained. **Action:** watch for an exceljs release that drops unzipper, or swap the reader for the in-house CSV path plus a maintained xlsx reader. Until then the Excel upload stays capped (150,000 rows, 50 MB by default) and is read in memory only.
