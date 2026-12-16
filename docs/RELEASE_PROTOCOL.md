# NahaLabs release protocol (mandatory)

Adopted 14 December 2026 by the owner. **No application goes to a paying client until it has passed the
technical audit, security audit, user acceptance test and final release gate, each with its own evidence.**
A beautiful application is not necessarily reliable. A working application is not necessarily secure.
A secure product is not necessarily commercially successful. All three need separate evidence.

The latest run of this protocol on ClaimTrace is in `docs/release/RELEASE_GATE_2026-12-16.md` (16 Dec 2026). The 14 Dec run was never saved to this repository.

## Five rules

1. **Give the reviewer the real codebase and a running copy.** Screenshots cannot prove backend logic,
   security or data integrity.
2. **Demand execution.** Run the tests, run the app, attack it. Reading code is not enough.
3. **Separate finding from fixing.** First record every problem, then fix them, then re-run everything.
4. **Demand evidence.** Every PASS names the test, command or observed result. Every FAIL has steps to
   reproduce. Anything not run is marked **NOT TESTED**, never assumed.
5. **Never test destructively in production.** Use an isolated copy, made-up data and test accounts.

## The seven stages (run in this order)

| Stage | Goal | Required checks |
|---|---|---|
| 1. Discovery | Understand requirements, architecture, features, dependencies | Failure pre-mortem; complete feature audit; hidden-problems audit; requirements fulfilment table |
| 2. Functional QA | Every feature and journey works end to end | Every screen opened; button and link checks; create/read/update/delete per entity; full user journeys; edge cases (empty, zero, maximum, duplicate, wrong format); business-rule checks against the written rules |
| 3. Security and privacy | No break-ins, leaks or wrong access | Security audit; cross-tenant and record-ID swapping (IDOR); privilege escalation; SQL injection and script-injection probes; CSRF; rate limits on sign-in and costly actions; secrets in code, builds and logs; dependency audit; upload abuse; security headers; OWASP Top 10 mapping; privacy audit (what personal data goes where) |
| 4. Reliability and performance | Behaviour under pressure and failure | Load at 10/100/1,000 users (more where the environment allows); stress to breaking point; spike; long-running memory check; database outage and recovery; restart persistence; duplicate and concurrent writes; backup **and restore** test; background jobs; external service failure |
| 5. User acceptance | A real first-time user succeeds | First-time user test; confusion test; phone, tablet and desktop sizes; accessibility (WCAG 2.2 AA, automated plus keyboard); empty states; error-message quality; client expectation audit; client acceptance simulation |
| 6. Fix and regression | Blockers fixed without breaking anything | Rank every issue by likelihood, severity, detectability and effort; fix; each fix gets a test that fails without it; re-run all suites; independent second opinion; evidence challenge (every claim mapped to proof) |
| 7. Production release | Deployment, monitoring, recovery and handover ready | Deployment audit on the real host; backup and recovery; monitoring and alerts; documentation audit; **final release gate** |

## Severity scale

- **Critical (release blocker):** exposes data, loses data or money, lets one client see another's data,
  or stops the client doing the main task.
- **High:** a main feature is wrong or misleading, a security control is missing, or a likely failure has
  no recovery.
- **Medium:** a real problem with a workaround, or a gap in hardening.
- **Low:** cosmetic, or unlikely with small impact.

## Final release gate (copy into the coding agent; do not skip)

> Act as an independent production release authority. You are responsible for deciding whether this
> application is safe, complete and reliable enough to deliver to a paying client.
>
> Conduct a final assessment of: functional completeness; critical user journeys; authentication and
> authorisation; data integrity and database security; API and integration reliability; application
> performance; mobile and desktop usability; accessibility; privacy and regulatory obligations; error
> handling and recovery; background jobs and notifications; deployment and rollback; monitoring and
> logging; documentation and handover.
>
> Run the available automated and manual tests. Do not claim that a test passed unless it was actually
> executed and the result was verified.
>
> Produce: (1) executive release assessment; (2) all critical and high-severity outstanding issues;
> (3) failed and unexecuted tests; (4) evidence of successful tests; (5) security and data-protection
> concerns; (6) performance and reliability results; (7) outstanding client requirements; (8) required
> fixes before release; (9) a final score out of 100; (10) a definitive recommendation: SHIP, SHIP WITH
> CONDITIONS or DO NOT SHIP.
>
> Do not give a positive recommendation simply because the application looks finished. Prioritise
> evidence, actual execution results and client risk. Never modify production data or perform
> destructive tests against live systems.

## Prompt library (use per stage)

The full prompt library the owner supplied on 14 Dec 2026 covers: the pre-mortem (30 causes of failure,
top six, warning signs); brutal assessment; hidden problems; overlooked assumptions; the 7-day client
disappointment test; 10 disaster scenarios; single points of failure; technical debt; feature, button,
journey, CRUD, form, navigation, state, edge-case and business-logic testing; the security list
(authentication, authorisation, cross-tenant, IDOR, SQL injection, XSS, CSRF, API security, rate limits,
secrets, dependencies, uploads, headers, OWASP, privilege escalation); database integrity, data loss,
duplicates, migrations, persistence, concurrency, backup, data lifecycle and time zones; load, stress,
spike, soak, slow network, large data, resources, caching and scalability; first-time user, confusion,
usability, mobile, cross-browser, accessibility, visual consistency, empty states, error messages,
loading and frustration; integrations, webhooks, payments, email, notifications, API limits, dependency
audit and reconnection; account and role scenarios; scheduled jobs, reminders, duplicate and missed runs,
queues, retries, monitoring, loops and cancellation; deployment and infrastructure; privacy, consent,
exposure, deletion, policy accuracy, residency, audit trail and regulation; AI-specific checks
(hallucination, prompt injection, data access across users, uncertainty, human approval, cost,
provider outage, personal data sent to providers, attribution, duplicate actions); documentation,
code quality, coverage, architecture, handover and maintainability; client expectations, value, adoption,
manual dependencies, cost, support, competition and commercial risk; and the success measures
(requirements status, feature scores, journey success rate, performance against thresholds, security
pass/fail/unverified, first-time success, business outcome, reliability, capacity, client sign-off
simulation, readiness score, ROI, competitive gaps and "would you buy it?"). Apply each item that fits
the product; mark the rest **not applicable** with a reason.
