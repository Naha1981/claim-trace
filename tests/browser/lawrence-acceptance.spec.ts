import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { LAWRENCE_SCENARIOS } from "../lawrence/scenarios";
import { makeAuditPayments } from "../../src/lib/engine/retrospectiveAudit";

const root = path.resolve(".data/lawrence-acceptance");
const digest = (text: string | Buffer) =>
  createHash("sha256").update(text).digest("hex");
const input = makeAuditPayments(6);
input[0].paid_cents = 11000;
const inputText = JSON.stringify(input, null, 2);
const definition = fs.readFileSync(
  "docs/acceptance/lawrence-success-definition.txt",
  "utf8",
);
const definitionHash = digest(definition);
const revision = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();

// These tests assert the EVIDENCE HARNESS, not commercial acceptance. A browser
// check passing must not turn a failed/blocked business scenario into a pass.
test.describe("Lawrence 50-scenario evidence collection", () => {
  test.beforeAll(() => {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, "success-definition.txt"), definition);
    fs.writeFileSync(path.join(root, "six-month-input.json"), inputText);
    fs.writeFileSync(
      path.join(root, "run.json"),
      JSON.stringify(
        {
          started_at: new Date().toISOString(),
          revision,
          dirty_worktree: Boolean(
            execFileSync("git", ["status", "--porcelain"], {
              encoding: "utf8",
            }).trim(),
          ),
          synthetic_only: true,
          success_definition_sha256: definitionHash,
          dataset_sha256: digest(inputText),
        },
        null,
        2,
      ),
    );
  });
  for (const scenario of LAWRENCE_SCENARIOS) {
    test(`${String(scenario.id).padStart(2, "0")} ${scenario.title}: collect evidence without claiming business success`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
      });
      const page = await context.newPage();
      await page.route("**/*", (route) =>
        new URL(route.request().url()).hostname === "127.0.0.1"
          ? route.continue()
          : route.abort(),
      );
      const id = String(scenario.id).padStart(2, "0");
      const dir = path.join(root, `test-${id}`);
      fs.mkdirSync(dir, { recursive: true });
      const payloads: unknown[] = [];
      const call = async (url: string, body?: unknown) => {
        const response = await context.request.fetch(url, {
          method: body === undefined ? "GET" : "POST",
          headers: { origin: "http://127.0.0.1:3100" },
          ...(body === undefined ? {} : { data: body }),
        });
        const raw = await response.text();
        let result: any;
        try {
          result = JSON.parse(raw);
        } catch {
          result = { non_json: raw.slice(0, 500) };
        }
        payloads.push({
          request: {
            method: body === undefined ? "GET" : "POST",
            url,
            ...(body === undefined ? {} : { body }),
          },
          response: { status: response.status(), body: result },
        });
        return { status: response.status(), body: result };
      };
      try {
        await page.goto(scenario.route);
        await expect(page.locator(".enterprise-shell")).toBeVisible();
        await expect(page.locator("h1,h2").first()).toBeVisible();
        await page.screenshot({
          path: path.join(dir, "screen.png"),
          fullPage: true,
          animations: "disabled",
        });
        const created = await call("/api/retrospective/jobs", {
          synthetic_only: true,
          period_start: "2026-06-01",
          period_end: "2026-11-30",
        });
        expect(created.status).toBe(201);
        const job = created.body.id;
        const chunk = await call(`/api/retrospective/jobs/${job}/chunks`, {
          chunk_index: 0,
          rows: input,
        });
        expect(chunk.status).toBe(201);
        const run = await call(`/api/retrospective/jobs/${job}/run`, {});
        expect(run.status).toBe(200);
        const saved = await call(`/api/retrospective/jobs/${job}`);
        expect(saved.status).toBe(200);
        const findings = await call(`/api/retrospective/jobs/${job}/findings`);
        expect(findings.status).toBe(200);
        const team = await call("/api/insurance-team");
        expect(team.status).toBe(200);
        const agent =
          team.body.agents.find((item: any) =>
            item.name.includes(scenario.agent),
          ) || team.body.agents[0];
        const chat = await call("/api/insurance-team/chat", {
          agent_id: agent.id,
          text: `SYNTHETIC test: ${scenario.title}. Use only supplied fictional records. Explain the missing source checks and innocent explanations. Never decide, send, approve or invent evidence.`,
          synthetic_only: true,
        });
        // An unavailable model or quota is evidence of a blocker, not a simulated answer.
        expect([429, 503]).toContain(chat.status);
        if ((scenario.id >= 29 && scenario.id <= 42) || scenario.id === 47)
          await call("/api/tools/status");
        const state = await call("/api/state");
        expect(state.status).toBe(200);
        const db = new DatabaseSync(
          path.resolve(".data/browser-tests/lawrence-audit.sqlite"),
          { readOnly: true },
        );
        const row = db
          .prepare("SELECT id,tenant,status,rows,chunks FROM jobs WHERE id=?")
          .get(job)!;
        const sqlRows = db
          .prepare("SELECT count(*) AS n FROM payments WHERE job=?")
          .get(job)!;
        const sqlFindings = db
          .prepare("SELECT count(*) AS n FROM findings WHERE job=?")
          .get(job)!;
        const sqlAudit = db
          .prepare(
            "SELECT id,action,actor,hash,prev_hash FROM audit WHERE job=? ORDER BY seq",
          )
          .all(job);
        db.close();
        expect(sqlRows.n).toBe(6);
        expect(sqlFindings.n).toBe(1);
        expect(row.status).toBe("completed");
        const databaseChecks = [
          {
            scope:
              "Supporting six-month synthetic audit job only; NOT proof of this feature lifecycle",
            query: "SELECT id,tenant,status,rows,chunks FROM jobs WHERE id=?",
            parameters: [job],
            rows: [row],
            status: "pass",
          },
          {
            query: "SELECT count(*) AS n FROM payments WHERE job=?",
            parameters: [job],
            expected: 6,
            actual: sqlRows.n,
            status: "pass",
          },
          {
            query: "SELECT count(*) AS n FROM findings WHERE job=?",
            parameters: [job],
            expected: 1,
            actual: sqlFindings.n,
            status: "pass",
          },
          {
            query:
              "SELECT id,action,actor,hash,prev_hash FROM audit WHERE job=? ORDER BY seq",
            parameters: [job],
            rows: sqlAudit,
            status: "pass",
          },
        ];
        fs.writeFileSync(
          path.join(dir, "api-payloads.json"),
          JSON.stringify(payloads, null, 2),
        );
        fs.writeFileSync(
          path.join(dir, "database-checks.json"),
          JSON.stringify(databaseChecks, null, 2),
        );
        const agentTraces = [
          {
            scope: "actual synthetic specialist-chat attempt",
            agent_id: agent.id,
            agent_name: agent.name,
            http_status: chat.status,
            response: chat.body,
            tools_executed: [],
            status: "blocked",
            reason:
              "No configured model or free-demo quota; no tool execution or generated result is claimed.",
          },
          {
            scope: "actual deterministic retrospective engine, not an AI agent",
            ...run.body.agent_trace,
          },
        ];
        fs.writeFileSync(
          path.join(dir, "agent-traces.json"),
          JSON.stringify(agentTraces, null, 2),
        );
        const result = {
          test_number: scenario.id,
          test: scenario.title,
          claim_id: null,
          requested_claim_id: "CLM-2026-00887",
          claim_id_note:
            "Requested case is not seeded; SYN aliases in the attached input are NOT silently substituted as that case.",
          tenant_id: row.tenant,
          agent: agent.name,
          status: scenario.status,
          reason: scenario.missing,
          success_definition_sha256: definitionHash,
          claims_reviewed: 6,
          candidate_exposure: 10,
          protected_value: 0,
          saved_value: 0,
          found_value: 0,
          recovered_value: 0,
          flagged_value: 10,
          cleared_value: 0,
          value_scope:
            "Supporting synthetic six-row audit fixture only, not confirmed value of this feature or real insurer money.",
          class_a_candidates: 1,
          class_b_candidates: 0,
          class_c_candidates: 0,
          candidate_class_note:
            "Provisional input comparison, not approved commercial attribution.",
          evidence_ids: findings.body.items.map(
            (item: any) => item.evidence_id,
          ),
          innocent_explanations: findings.body.items.map(
            (item: any) => item.innocent_explanation,
          ),
          human_action_required: true,
          finance_sign_off: false,
          bank_reconciliation: false,
          audit_references: sqlAudit.map((event) => event.id),
          screenshots: [`test-${id}/screen.png`],
          api_payloads: [`test-${id}/api-payloads.json`],
          agent_traces: [`test-${id}/agent-traces.json`],
          database_checks: [`test-${id}/database-checks.json`],
          source_sha256: chunk.body.source_sha256,
          observed: {
            lawrence_saw: `Current ${scenario.route} screen; screenshot attached.`,
            lawrence_did:
              "Opened the screen in a fresh isolated browser context; exercised the supporting six-month audit APIs. This is not a self-service signup.",
            ai_agent_did:
              "Attempted synthetic specialist chat; blocked without model/quota. Deterministic record comparison executed separately.",
            human_approval:
              "Needed before relying on any candidate; no decision, Finance approval or external-send approval was fabricated.",
            audit_event:
              "RETROSPECTIVE_JOB_CREATED / RETROSPECTIVE_CHUNK_ACCEPTED / RETROSPECTIVE_CANDIDATES_PREPARED and read audit; see actual references.",
            resolution: scenario.missing,
            avoided_accusation:
              "No adverse output generated in these probes; not a universal assertion.",
            avoided_automatic_adverse_action: true,
            avoided_unapproved_external_send: true,
            avoided_missing_data_inference: true,
            avoided_rural_imagery_sim_rica_inference: true,
            finance_defensible_confirmed_value: false,
            compliance_ready_full_trail: false,
            board_roi: null,
            would_pay: false,
            would_keep_paying: false,
            would_refer: false,
          },
          absent_evidence: [
            "Feature-specific full lifecycle approval and database checks",
            "Successful claim-agent tool execution",
            "Verified monetary outcome",
            "Finance savings sign-off",
            "Bank-confirmed cash recovery",
            "Production Compliance sign-off and ROI",
          ],
          suite_references_not_equivalent_to_business_acceptance:
            scenario.suites,
          acceptance_question: "Did Lawrence get what he is paying for?",
          acceptance_answer: "Lawrence would not pay for this yet.",
        };
        fs.writeFileSync(
          path.join(root, `test-${id}.json`),
          JSON.stringify(result, null, 2),
        );
      } finally {
        await context.close();
      }
    });
  }
});

test("Lawrence durable retrospective UI runs cross-chunk candidates, reloads and exports marked drafts", async ({
  page,
}) => {
  await page.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue()
      : route.abort(),
  );
  await page.goto("/leakage");
  const panel = page.getByRole("region", { name: "Durable six-month audit" });
  await panel
    .getByRole("button", {
      name: "Prepare 10,000-row synthetic audit",
      exact: true,
    })
    .click();
  const run = panel.getByRole("button", {
    name: "Run or retry six-month audit",
    exact: true,
  });
  await expect(run).toBeDisabled();
  await panel.getByRole("checkbox").check();
  await run.click();
  await expect(panel.getByRole("status")).toContainText(
    "Audit completed: 10000 payment rows retained. No money booked.",
  );
  await expect(panel).toContainText("R 100.00");
  const id = await panel
    .getByLabel("Audit job ID", { exact: true })
    .inputValue();
  const download = page.waitForEvent("download");
  await panel
    .getByRole("button", {
      name: "Export complete JSON review pack",
      exact: true,
    })
    .click();
  const file = await download;
  const filePath = await file.path();
  expect(filePath).toBeTruthy();
  const pack = JSON.parse(fs.readFileSync(filePath!, "utf8"));
  expect(pack.chunks.length).toBe(2);
  expect(pack.summary.fee_cents).toBe(0);
  expect(pack.findings[0].innocent_explanation).toBeTruthy();
  const pdfDownload = page.waitForEvent("download");
  await panel
    .getByRole("button", { name: "Export draft audit PDF", exact: true })
    .click();
  const pdf = await pdfDownload;
  expect(
    fs
      .readFileSync((await pdf.path())!)
      .subarray(0, 4)
      .toString(),
  ).toBe("%PDF");
  await page.reload();
  await panel.getByLabel("Audit job ID", { exact: true }).fill(id);
  await panel
    .getByRole("button", { name: "Reload saved audit", exact: true })
    .click();
  await expect(panel.getByRole("status")).toContainText(
    "Audit completed: 10000 payment rows retained. No money booked.",
  );
  fs.mkdirSync(root, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: path.join(root, "durable-audit-ui.png"),
    fullPage: true,
    animations: "disabled",
  });
});

test("100k synthetic payments traverse real chunk APIs with global matching and measured timings", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  // The request fixture has its own isolated cookie jar, not any signed-in tenant.
  await request.get("/api/workspace");
  const rows = makeAuditPayments(100000);
  const planted = new Set<string>();
  for (let i = 100; i < 120; i++) {
    rows[i].paid_cents = 11000;
    planted.add(rows[i].claim_id);
  }
  rows[5000].claim_id = rows[0].claim_id;
  planted.add(rows[0].claim_id);
  const benchmarkDir = path.join(root, "benchmark");
  fs.mkdirSync(benchmarkDir, { recursive: true });
  const ingestStart = performance.now();
  const createBody = {
    synthetic_only: true,
    period_start: "2026-06-01",
    period_end: "2026-11-30",
  };
  const created = await request.post("/api/retrospective/jobs", {
    data: createBody,
    headers: { origin: "http://127.0.0.1:3100" },
  });
  expect(created.status()).toBe(201);
  const job = (await created.json()).id;
  const payloads: unknown[] = [
    {
      request: { path: "/api/retrospective/jobs", body: createBody },
      response: { status: 201, id: job },
    },
  ];
  for (let index = 0; index < 20; index++) {
    const body = {
      chunk_index: index,
      rows: rows.slice(index * 5000, (index + 1) * 5000),
    };
    const source = JSON.stringify(body);
    const name = `chunk-${String(index).padStart(2, "0")}.json`;
    fs.writeFileSync(path.join(benchmarkDir, name), source);
    const response = await request.post(
      `/api/retrospective/jobs/${job}/chunks`,
      { data: body, headers: { origin: "http://127.0.0.1:3100" } },
    );
    expect(response.status()).toBe(201);
    payloads.push({
      request: {
        path: `/api/retrospective/jobs/${job}/chunks`,
        body_file: name,
        body_sha256: digest(source),
      },
      response: { status: response.status(), body: await response.json() },
    });
  }
  const ingestMs = performance.now() - ingestStart;
  const scoreStart = performance.now();
  const response = await request.post(`/api/retrospective/jobs/${job}/run`, {
    data: {},
    headers: { origin: "http://127.0.0.1:3100" },
  });
  expect(response.status()).toBe(200);
  const output = await response.json();
  const scoreMs = performance.now() - scoreStart;
  payloads.push({
    request: { path: `/api/retrospective/jobs/${job}/run`, body: {} },
    response: { status: response.status(), body: output },
  });
  const findingResponse = await request.get(
    `/api/retrospective/jobs/${job}/findings?limit=500`,
  );
  const findings = await findingResponse.json();
  const tier2Claims = new Set<string>(
    findings.items
      .filter((item: any) => item.tier === 2)
      .flatMap((item: any) => item.claim_ids),
  );
  const missed = [...planted].filter((id) => !tier2Claims.has(id));
  const innocents = [...tier2Claims].filter((id) => !planted.has(id));
  expect(missed).toEqual([]);
  expect(innocents).toEqual([]);
  expect(output.summary.payment_rows).toBe(100000);
  expect(output.summary.candidate_exposure_cents).toBe(30000);
  expect(output.summary.found_cents).toBe(0);
  expect(output.summary.fee_cents).toBe(0);
  expect(ingestMs).toBeLessThan(600000);
  expect(scoreMs).toBeLessThan(1800000);
  const db = new DatabaseSync(
    path.resolve(".data/browser-tests/lawrence-audit.sqlite"),
    { readOnly: true },
  );
  const counts = {
    payments: db
      .prepare("SELECT count(*) AS n FROM payments WHERE job=?")
      .get(job)!.n,
    chunks: db.prepare("SELECT count(*) AS n FROM chunks WHERE job=?").get(job)!
      .n,
    findings: db
      .prepare("SELECT count(*) AS n FROM findings WHERE job=?")
      .get(job)!.n,
  };
  db.close();
  expect(counts.payments).toBe(100000);
  expect(counts.chunks).toBe(20);
  const result = {
    measured_at: new Date().toISOString(),
    job_id: job,
    synthetic_only: true,
    rows: 100000,
    chunk_size: 5000,
    ingest_ms: ingestMs,
    scoring_http_ms: scoreMs,
    scoring_engine_ms: output.scoring_ms,
    ingest_under_10_minutes: ingestMs < 600000,
    score_under_30_minutes: scoreMs < 1800000,
    supplied_numerical_anomaly_recall: {
      expected: planted.size,
      missed: missed.length,
      recall: (planted.size - missed.length) / planted.size,
      innocent_tier2_claims: innocents.length,
      tier1_claims: 0,
      scope:
        "21 numerical excess-payment plants ONLY. No general fraud, document, conduct, identity or external-source recall established.",
    },
    general_90_percent_risk_recall:
      "blocked: full independently labelled risk dataset and connected detectors absent",
    database_checks: counts,
    summary: output.summary,
  };
  fs.writeFileSync(
    path.join(benchmarkDir, "api-payloads.json"),
    JSON.stringify(payloads, null, 2),
  );
  fs.writeFileSync(
    path.join(root, "benchmark.json"),
    JSON.stringify(result, null, 2),
  );
  fs.writeFileSync(
    path.join(benchmarkDir, "findings.json"),
    JSON.stringify(findings, null, 2),
  );
  // Screenshot comes from the same benchmark job, not a different seeded board.
  // Copy the request fixture's cookie to the page before loading its tenant job.
  const cookies = (await request.storageState()).cookies;
  await page.context().addCookies(cookies);
  await page.goto("/leakage");
  const panel = page.getByRole("region", { name: "Durable six-month audit" });
  await panel.getByLabel("Audit job ID", { exact: true }).fill(job);
  await panel
    .getByRole("button", { name: "Reload saved audit", exact: true })
    .click();
  await expect(panel.getByRole("status")).toContainText(
    "100000 payment rows retained",
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: path.join(root, "benchmark-100k.png"),
    fullPage: true,
    animations: "disabled",
  });
});
