import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { lawrenceAuditRoutes } from "./lawrenceAudit";
import { apiIdentity } from "./apiIdentity";
import { signToken } from "./auth";
import { makeAuditPayments } from "../src/lib/engine/retrospectiveAudit";

const secret = "synthetic-lawrence-integration-only";
const token = (tenant: string, role = "insurer_admin") =>
  signToken(
    {
      user_id: "SYN-LAWRENCE",
      email: "synthetic@example.invalid",
      role: role as any,
      tenant_id: tenant,
    },
    secret,
  );
async function open(file: string) {
  const routes = lawrenceAuditRoutes(file);
  const app = express();
  app.use(express.json({ limit: "8mb" }));
  app.use(
    "/audit",
    apiIdentity(
      () => "ws_synthetic_test",
      () => null,
      { NAHASHIELD_AUTH_SECRET: secret },
    ),
    routes,
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + (server.address() as any).port + "/audit";
  const request = async (
    url: string,
    body?: unknown,
    tenant = "SYN-TENANT-A",
    role = "insurer_admin",
  ) => {
    const response = await fetch(base + url, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: "Bearer " + token(tenant, role),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  };
  return {
    request,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      routes.closeStore();
    },
  };
}

test("durable chunk audit: replay, changed-content conflict, cross-chunk match, restart, isolation and SQL checks", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lawrence-"));
  const file = path.join(dir, "audit.sqlite");
  let http = await open(file);
  try {
    const created = await http.request("/jobs", {
      synthetic_only: true,
      period_start: "2026-06-01",
      period_end: "2026-11-30",
    });
    assert.equal(created.status, 201);
    const id = created.body.id;
    const rows = makeAuditPayments(5001);
    rows[5000].claim_id = rows[0].claim_id;
    const chunk = { chunk_index: 0, rows: rows.slice(0, 5000) };
    assert.equal((await http.request(`/jobs/${id}/chunks`, chunk)).status, 201);
    assert.equal(
      (await http.request(`/jobs/${id}/chunks`, chunk)).body.replayed,
      true,
    );
    assert.equal(
      (
        await http.request(`/jobs/${id}/chunks`, {
          ...chunk,
          rows: chunk.rows.map((row) =>
            Object.fromEntries(Object.entries(row).reverse()),
          ),
        })
      ).body.replayed,
      true,
    );
    assert.equal(
      (
        await http.request(`/jobs/${id}/chunks`, {
          ...chunk,
          rows: [{ ...rows[0], paid_cents: 20000 }],
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await http.request(`/jobs/${id}/chunks`, {
          chunk_index: 1,
          rows: [rows[0]],
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await http.request(`/jobs/${id}/chunks`, {
          chunk_index: 1,
          rows: [rows[5000]],
        })
      ).status,
      201,
    );
    assert.equal(
      (await http.request(`/jobs/${id}/run`, {})).body.summary
        .candidate_exposure_cents,
      10000,
    );
    assert.equal(
      (await http.request(`/jobs/${id}/run`, {})).body.replayed,
      true,
    );
    assert.equal(
      (await http.request(`/jobs/${id}`, undefined, "SYN-TENANT-B")).status,
      404,
    );
    assert.equal(
      (await http.request(`/jobs/${id}/findings`, undefined, "SYN-TENANT-B"))
        .status,
      404,
    );
    assert.equal(
      (await http.request(`/jobs/${id}/run`, {}, "SYN-TENANT-B")).status,
      404,
    );
    assert.equal(
      (
        await http.request(
          `/jobs/${id}`,
          undefined,
          "SYN-TENANT-A",
          "executive",
        )
      ).status,
      403,
    );
    assert.equal(
      (await http.request(`/jobs/${id}/findings?limit=10000`)).status,
      400,
    );
    await http.close();
    http = await open(file);
    const snapshot = await http.request(`/jobs/${id}`);
    assert.equal(snapshot.status, 200);
    assert.equal(snapshot.body.rows, 5001);
    assert.equal(snapshot.body.chunks.length, 2);
    assert.equal(snapshot.body.summary.found_cents, 0);
    assert.equal(snapshot.body.summary.finance_sign_off, false);
    const findings = await http.request(`/jobs/${id}/findings`);
    assert.equal(findings.body.items.length, 1);
    assert(findings.body.items[0].evidence_id);
    assert(findings.body.items[0].innocent_explanation);
    const db = new DatabaseSync(file, { readOnly: true });
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM payments WHERE job=?").get(id)!.n,
      5001,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM chunks WHERE job=?").get(id)!.n,
      2,
    );
    const events = db
      .prepare(
        "SELECT id,tenant,job,actor,action,at,detail,prev_hash,hash FROM audit ORDER BY seq",
      )
      .all();
    let prev = "";
    for (const event of events) {
      const { hash: digest, ...payload } = event;
      assert.equal(payload.prev_hash, prev);
      assert.equal(
        digest,
        createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
      );
      prev = String(digest);
    }
    db.close();
  } finally {
    await http.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("audit rejects malformed periods, missing acknowledgement, oversized chunks and real identifiers atomically", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lawrence-"));
  const file = path.join(dir, "audit.sqlite");
  const http = await open(file);
  try {
    for (const body of [
      {},
      {
        synthetic_only: true,
        period_start: "2026-06-01",
        period_end: "2026-10-31",
      },
      {
        synthetic_only: true,
        period_start: "2026-02-30",
        period_end: "2026-11-30",
      },
    ])
      assert.equal((await http.request("/jobs", body)).status, 400);
    const job = (
      await http.request("/jobs", {
        synthetic_only: true,
        period_start: "2026-06-01",
        period_end: "2026-11-30",
      })
    ).body.id;
    assert.equal((await http.request(`/jobs/${job}/run`, {})).status, 409);
    assert.equal(
      (
        await http.request(`/jobs/${job}/chunks`, {
          chunk_index: 0,
          rows: makeAuditPayments(5001),
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await http.request(`/jobs/${job}/chunks`, {
          chunk_index: 0,
          rows: [{ ...makeAuditPayments(1)[0], bank_alias: "1234567890" }],
        })
      ).status,
      400,
    );
    assert.equal((await http.request(`/jobs/${job}`)).body.rows, 0);
  } finally {
    await http.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("accepted source seals catch persisted row mutation before scoring", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lawrence-"));
  const file = path.join(dir, "audit.sqlite");
  const http = await open(file);
  try {
    const job = (
      await http.request("/jobs", {
        synthetic_only: true,
        period_start: "2026-06-01",
        period_end: "2026-11-30",
      })
    ).body.id;
    const rows = makeAuditPayments(1);
    assert.equal(
      (await http.request(`/jobs/${job}/chunks`, { chunk_index: 0, rows }))
        .status,
      201,
    );
    const db = new DatabaseSync(file);
    db.prepare("UPDATE payments SET payload=? WHERE job=?").run(
      JSON.stringify({ ...rows[0], paid_cents: 90000 }),
      job,
    );
    db.close();
    const response = await http.request(`/jobs/${job}/run`, {});
    assert.equal(response.status, 503);
    assert.match(response.body.error, /integrity/);
    const stored = new DatabaseSync(file, { readOnly: true });
    assert.equal(
      stored.prepare("SELECT count(*) AS n FROM findings WHERE job=?").get(job)!
        .n,
      0,
    );
    assert.equal(
      stored.prepare("SELECT result FROM jobs WHERE id=?").get(job)!.result,
      null,
    );
    stored.close();
  } finally {
    await http.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
