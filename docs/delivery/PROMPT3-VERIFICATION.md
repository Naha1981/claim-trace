# Prompt 3 — Verification record

**Outcome: documentation PASS; product/release BLOCKED.** Audit snapshot `649b06287872207cf5996e46c8128abdc6feb864`, 2026-11-29 UTC. This report applies only to the inventory/map documentation changes. No product tests are claimed as freshly rerun here.

## Changed files

- `docs/delivery/FEATURE_INVENTORY.md`: source/branch feature matrix, detailed cards, store boundaries, dependency diagram, mismatch register and reproducible validator.
- `docs/delivery/feature-inventory.json`: 34 capabilities with exactly one permitted status each; 20 store boundaries; coverage references and insurer-work notes.
- `docs/delivery/PROMPT3-VERIFICATION.md`: commands, outcomes and limits.
- `docs/delivery/AUTONOMOUS_RUN.md` and `README.md`: bounded Prompt 3 completion and unchanged licence/release holds.

## Commands and results

All commands ran from `/home/user/claim-trace`. Final check results below are the results of the checks reproduced in this report and the inventory document.

| Exact command / reproducible check | Exit | Result | Evidence boundary |
|---|---|---|---|
| `git fetch origin main` | 0 | fetched main `9a0a75ac6347e61d5d88ce856fdfe42572531a81` | No checkout or merge |
| `git rev-list --left-right --count HEAD...origin/main` | 0 | `3 2` before this documentation commit | Branch divergence, not dropped-feature permission |
| `git show --stat --oneline e851e6c` | 0 | main-only annotation commit: 3 files, 294 insertions | App/routes and new EvidenceAnnotator absent from this branch |
| Python inventory validator in FEATURE_INVENTORY §8 | 0 | 34 features, 20 store boundaries, all 48 registered base routes covered | Schema/reference/path coverage; not executable wiring proof |
| Python documentation structure validator below | 0 | Four Markdown documents, local links, matching detail cards and exact five-file documentation-only scope | No configured Markdown linter exists in package.json |
| `python3 -m json.tool docs/delivery/feature-inventory.json > /dev/null` | 0 | Valid JSON | No production truth inferred from format |
| `node scripts/check-wording.cjs` | 0 | Clean, 103 files scanned | Existing UI-source wording gate does not scan delivery docs |
| `node scripts/check-provenance.mjs` | 0 | Completeness PASS, 28 reviews open | NOT legal clearance or release approval |
| `node scripts/check-provenance.mjs --strict` | 2 | Expected unresolved-review hold | BLOCKED remains, not a product regression |
| `git diff --check` | 0 | No whitespace errors | New documents also inspected by structure check |
| Protected-file hash check below | 0 | All three match pre-outcome values | No release-policy, lockfile or programme alteration |

Authoring checks initially exited 1 when the JSON was absent, then caught a scratch-generator missing argument and a guessed map adapter path that did not exist. These were corrected before final validation; no fabricated runtime RED-to-GREEN result is implied. Exploratory shell reads that tried absent paths also produced errors; final referenced paths all exist. A source-inspection shell command ended exit 2 on an optional missing-file `ls`; its earlier successful fetch/log/read output was retained. An initial verification-report heredoc failed with a shell/Python quoting error before writing the report; this was corrected and the final embedded checks executed. The initial documentation-table checker also assumed a fixed column count; it was corrected to verify consistent widths separately for each table; fence checks were restricted to start-of-line fences rather than quoted strings inside the embedded checker.

The Notion read was read-only, selected sections rather than a full-page audit. It included the supplied initial decisions and later A14–A18 amendments; the supplied future date is explicitly qualified in the inventory. No Notion edits or deployment checks were performed.

## Reproduce documentation structure validation

Run before committing the five-file outcome, from repository root. The last scope assertion intentionally checks the uncommitted diff; after committing, inspect `git show --name-only <Prompt-3-commit>` instead.

```sh
python3 - <<'PY'
from pathlib import Path
import json,re,subprocess
base=Path('docs/delivery')
names=['FEATURE_INVENTORY.md','PROMPT3-VERIFICATION.md','AUTONOMOUS_RUN.md','README.md']
d=json.loads((base/'feature-inventory.json').read_text()); text=(base/'FEATURE_INVENTORY.md').read_text()
links=0
for name in names:
 s=(base/name).read_text()
 assert len(re.findall(r'^```',s,re.M))%2==0, name+' unclosed code fence'
 assert s.startswith('# '), name+' missing title'
 assert not re.search(r'^(<<<<<<<|=======|>>>>>>>)',s,re.M), name+' conflict markers'
 for target in re.findall(r'\[[^\]\n]+\]\(([^)]+)\)',s):
  if re.match(r'https?://|#',target):continue
  assert (base/target.split('#')[0]).exists(),(name,target)
  links+=1
 columns=None
 for line in s.splitlines():
  if not line.startswith('|'):
   columns=None
   continue
  count=len(re.findall(r'(?<!\\)\|',line))
  if columns is None:columns=count
  assert count==columns,(name,line)
for r in d['features']:
 assert text.count('### '+r['id']+' — ')==1,r['id']
 assert '**Status:** '+r['status'] in text,r['id']
 for key in ['current_behavior','customer_impact','insurer_remaining','decision_comparison']:
  assert r[key] in text,(r['id'],key)
 for path in r['source_paths']+r['test_files']:assert '`'+path+'`' in text,path
changed=set(subprocess.check_output(['git','diff','--name-only'],text=True).splitlines())
changed.update(subprocess.check_output(['git','ls-files','--others','--exclude-standard'],text=True).splitlines())
expected={str(base/n) for n in names}|{str(base/'feature-inventory.json')}
assert changed==expected,(changed,expected)
print(f'Documentation structure PASS: {len(names)} Markdown files, {links} local links, 34 matching detail cards; only 5 intended documentation files changed')
PY
```

## Protected-file hash verification

```sh
python3 - <<'PY'
from pathlib import Path
from hashlib import sha256
expected = {
    'server/releasePolicy.ts': 'd835be6863ae9eeccca8959e5224075ec598d6c338277851f4fd4ce01c8322f2',
    'package-lock.json': 'dd5f1b1017124dda2ab55b6007434b5108574ea60ad70b951ef7b2bacb745518',
    'docs/delivery/BUILD_PROGRAMME.md': 'e1b3695ad6f97a3d0a58d13b842cdfed9639c6406c1fc35629d0c32577f8f95b',
}
for name, value in expected.items():
    assert sha256(Path(name).read_bytes()).hexdigest() == value, name
print('Protected-file hashes PASS: release policy, root lockfile and supplied programme unchanged')
PY
```

## Not run / not cleared

No new unit/acceptance/E2E/promotion/lock/native/ASR/provider/model/portal/render suite was executed for this documentation-only outcome. Previous Prompt 2 unit result (607 pass, 1 skip) and historical Prompt 1 E2E result (113 pass, 2 fail, 4 skip) remain historical evidence, not current reruns. Maps remain explicitly deferred to final hardening, not fixed. Rights/licence reviews, independent insurer acceptance and exact deployment/data-processing authority remain unresolved. n8n remains held and absent.

## Review, manual work and rollback

Review [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md), especially the Fabric branch gap, separate Whisper preview, Docling sample/runtime distinction, known cross-generator miss, video duration mismatch and fragmented persistence. Prompt 4 has not started. No request for a merge or production approval is implied. Revert only this bounded documentation commit to roll back; do not reset the branch, remove guards or run historical infrastructure rollback commands.
