# Memory: fitting a 512 MB plan

Last measured 15 Dec 2026. Evidence (screenshots with the reading stamped on, raw figures, logs) is in
`docs/evidence/memory-2026-12-15/`.

## What changed

1. **Production runs the built server, not the dev toolchain.** `npm start` used to run `tsx server.ts`. That
   meant npm, then the tsx launcher, then Node with a loader that turns TypeScript into JavaScript as each file
   loads, and keeps the result in memory. `npm run build` now also runs `scripts/build-server.mjs` (esbuild,
   already a dependency), and `npm start` runs `node --max-old-space-size=320 --max-semi-space-size=16 server/app.built.mjs`
   (the second flag added 17 Dec 2026: on Node 24 the first alone gave a 512 MB heap limit, because the
   young generation grew to 192 MB; with it the limit is 368 MB).
   Development is unchanged (`npm run dev` still uses tsx). The build output sits in `server/` and is ignored
   by git, so every server file still finds the files next to it.
2. **Vite is loaded only in development.** `server.ts` imported it at the top even though production never
   uses it.
3. **Large single-use libraries load on first use** (`server/lazyModules.ts`): PDF export (jspdf,
   jspdf-autotable), Excel reading (exceljs), zip reading (adm-zip), and the icon set behind the readable
   `/review` page (lucide-react). Each costs 15–30 MB once loaded. Every feature still works; the first PDF,
   Excel file or `/review` visit after a restart loads its library.
4. **The memory limit is read from the container** (`server/memoryBudget.ts`). Before, the file-reading
   workers sized themselves from the host machine's memory. On Render that is the whole host, far more than
   the plan, so one large file could get the service killed. They now take 60% of the real limit and leave at
   least 200 MB for the server: 307 MB on a 512 MB plan, and the same figures as before on 1 GB and larger.
   Big-file workers run one at a time on plans under 1 GB.
5. **Running out fails clearly.**
   - Inside the JavaScript heap: the 320 MB heap cap makes Node stop with its own message, "FATAL ERROR: Reached
     heap limit … JavaScript heap out of memory". Node 22 already sizes its heap from the container (259 MB at
     512 MB); the explicit cap gives the same limit on every host, including one where Node cannot see the
     container limit and would otherwise allow about 2 GB.
   - Everywhere else (worker threads, buffers, native libraries): a guard checks memory every 2 seconds. It
     logs a warning at 80% of the limit. At 95% it logs `MEMORY_LIMIT_REACHED`, then uses the server's normal
     clean stop (stop taking requests, save, exit code 70), so the host restarts the service instead of
     killing it without a message.
   - At start-up the log states the limit, e.g. `[ClaimTrace] memory: limit 512 MB (container limit), Node
     heap cap 323 MB, file workers up to 307 MB each`.
   - `CLAIMTRACE_MEMORY_LIMIT_MB` overrides the limit if a host hides it.

Nothing was removed or hidden. No screen, route, schema, sign-in, role, row-level security or sample-data
behaviour changed.

## Measured

All figures are the memory of the whole process tree (npm plus the server, resident set size), measured
the same way before and after. "Container" is what the 512 MB cgroup itself counted. The "after" runs were
inside a real kernel-enforced 512 MB limit with swap off. Same insurer database (TLS verify-full,
row-level security forced on 30 tables), signed in as an insurer admin.

| Insurer data, signed in as insurer admin | Before (MB) | After (MB) | After, container (MB) |
|---|---:|---:|---:|
| After start-up | 313.7 | 161.9 | 62.9 |
| Signed out: landing | 315.8 | 164.2 | 65.2 |
| Signed out: sign-in page | 316.0 | 164.5 | 65.6 |
| Dashboard | 318.6 | 169.6 | 70.8 |
| Claims list | 319.4 | 169.7 | 70.8 |
| One case open | 319.4 | 169.7 | 70.8 |
| AI agents | 320.4 | 170.1 | 71.2 |
| AI agents: team | 320.5 | 170.8 | 71.8 |
| Search "AI agents" (5 results) | 320.6 | 171.2 | 72.3 |
| Steady state, 30 s later | 320.6 | 171.3 | 72.3 |
| Load: 24,000 requests, 100 at a time, peak | 474.3 | 218.7 | 119.8 |
| Load: 30 s after | 328.3 | 187.3 | — |

| Sample data (Render demo settings) | Before (MB) | After (MB) |
|---|---:|---:|
| After start-up | 309.9 | 152.6 |
| After the same walk, steady state | 316.7 | 159.3 |

The server process alone is about 100 MB after start-up; npm, which Render's `npm start` keeps as the
parent, is about 60 MB of the totals above.

The 566 MB figure quoted earlier was a single reading during an earlier load test on older code. On the
same load test, before this change, we measured a 474 MB peak.

## Runaway tests (512 MB cgroup)

- Slow leak outside the heap (8 MB a second): warning at 421 MB (82%), then `MEMORY_LIMIT_REACHED` at
  485 MB, clean stop, exit 70. The kernel killed nothing (`oom_kill 0`).
- Runaway inside the heap: Node's "Reached heap limit … JavaScript heap out of memory" at the cap, exit 134.
  The kernel killed nothing.

## Checks that keep it this way

- `tests/ci-gates/production-server.spec.ts`. `npm start` must be the built server with the cap. Vite must
  not load at start-up. No server file may load the single-use libraries at start-up. The built start-up
  bundle must not import Vite, tsx or those libraries.
- `server/memoryBudget.test.ts` covers the limit order, the worker sizes, and the guard's thresholds and
  clean stop.
- The CI step "Production server memory" runs `scripts/check-production-memory.mjs`. It starts the app with
  `npm start`, signs in, loads the main pages and API calls, and fails above 300 MB for npm and the server
  together.

## Plans

On Render free and starter (512 MB) the app measures 160–220 MB with npm included, under the 400 MB target.
A large Excel or CSV upload still uses a worker of up to 307 MB for as long as it runs. On 512 MB that is
one file at a time. For several large uploads at once, a 1 GB or larger plan is still the right choice. To
use more heap on a larger plan, raise `--max-old-space-size` in `package.json` "start".
