import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { enterpriseOperationsRoutes } from './enterpriseOperations';
import { apiIdentity } from './apiIdentity';
import { signToken } from './auth';

const secret = 'synthetic-enterprise-tests-only';
const input = {
  kind: 'inquiry',
  title: 'Synthetic document inquiry',
  case_ref: 'SYN-CLM-001',
  body: 'Please review the original source documents. No decision has been made.',
  channel: 'whatsapp',
};
const csv = (id: string, ref = 'SYN-REF') =>
  `line_id,date,reference,amount\n${id},2026-11-29,${ref},1250.00`;
const actor = (id: string, role = 'insurer_admin', tenant = 'tenant_A') => ({
  authorization:
    'Bearer ' +
    signToken(
      {
        user_id: id,
        email: `${id}@example.invalid`,
        role: role as any,
        tenant_id: tenant,
      },
      secret,
    ),
});
type Result = { status: number; body: any };
type Request = (
  url: string,
  body?: unknown,
  headers?: Record<string, string>,
  method?: string,
) => Promise<Result>;
async function server(
  database: string,
  run: (request: Request) => Promise<void>,
) {
  const router = enterpriseOperationsRoutes({ database });
  const app = express();
  app.use(express.json());
  app.use(
    '/enterprise',
    apiIdentity(
      () => 'ws_synthetic_visitor',
      () => null,
      { NAHASHIELD_AUTH_SECRET: secret },
    ),
    router,
  );
  const http = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => http.once('listening', resolve));
  const base = `http://127.0.0.1:${(http.address() as any).port}/enterprise`;
  const request: Request = async (url, body, headers = {}, method) => {
    const res = await fetch(base + url, {
      method: method || (body === undefined ? 'GET' : 'POST'),
      headers: {
        'content-type': 'application/json',
        'idempotency-key': crypto.randomUUID(),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: await res.json() };
  };
  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve) => http.close(() => resolve()));
    router.closeStore();
  }
}
async function fixture(run: (request: Request) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claimtrace-enterprise-'));
  try {
    await server(path.join(dir, 'state.sqlite'), run);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('sample drafts persist without accepting forged actor or tenant fields', () =>
  fixture(async (request) => {
    const created = await request(
      '/drafts',
      {
        ...input,
        created_by: 'fake-finance',
        tenant_id: 'tenant_B',
        status: 'reviewed',
        review: { actor: 'fake' },
      },
      { 'x-tenant-id': 'tenant_B', 'x-nahashield-role': 'finance' },
    );
    assert.equal(created.status, 201);
    assert.equal(created.body.created_by, 'sample-visitor');
    assert.equal(created.body.status, 'draft');
    assert.equal(created.body.review, undefined);
    const state = await request('/state');
    assert.equal(state.body.drafts.length, 1);
    assert.equal(state.body.audit_valid, true);
    assert.equal(state.body.external_delivery_enabled, false);
    assert.equal(
      (
        await request(
          '/state',
          undefined,
          actor('other', 'insurer_admin', 'tenant_B'),
        )
      ).body.drafts.length,
      0,
    );
  }));
test('draft creation and replay survive a router restart with payload conflicts rejected', async () => {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'claimtrace-enterprise-restart-'),
  );
  const database = path.join(dir, 'api.sqlite');
  let first: Result;
  try {
    await server(database, async (request) => {
      first = await request('/drafts', input, {
        'idempotency-key': 'restart-key',
      });
      assert.equal(first.status, 201);
    });
    await server(database, async (request) => {
      assert.deepEqual(
        await request('/drafts', input, { 'idempotency-key': 'restart-key' }),
        first,
      );
      assert.equal(
        (
          await request(
            '/drafts',
            { ...input, title: 'Changed input' },
            { 'idempotency-key': 'restart-key' },
          )
        ).status,
        409,
      );
      const state = await request('/state');
      assert.equal(state.body.drafts.length, 1);
      assert.equal(state.body.audit.length, 1);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('draft updates enforce versions and lock content while pending or reviewed', () =>
  fixture(async (request) => {
    const created = (await request('/drafts', input, actor('author'))).body;
    const url = `/drafts/${created.id}`;
    assert.equal(
      (
        await request(
          url + '/revise',
          { ...input, version: 99 },
          actor('author'),
        )
      ).status,
      409,
    );
    assert.equal(
      (await request(url + '/revise', { ...input, version: 1 }, actor('other')))
        .status,
      403,
    );
    const edited = await request(
      url + '/revise',
      { ...input, version: 1, title: 'Updated document inquiry' },
      actor('author'),
    );
    assert.equal(edited.body.version, 2);
    assert.notEqual(edited.body.content_sha256, created.content_sha256);
    assert.equal(
      (await request(url + '/submit', { version: 2 }, actor('author'))).body
        .status,
      'pending_review',
    );
    assert.equal(
      (
        await request(
          url + '/revise',
          { ...input, version: 3 },
          actor('author'),
        )
      ).status,
      409,
    );
    assert.equal(
      (await request(url + '/submit', { version: 3 }, actor('author'))).status,
      409,
    );
  }));
test('content review requires a different authenticated authorised reviewer and a reason', () =>
  fixture(async (request) => {
    const created = (await request('/drafts', input, actor('author'))).body;
    const url = `/drafts/${created.id}`;
    await request(url + '/submit', { version: 1 }, actor('author'));
    const decision = {
      version: 2,
      decision: 'approve_content',
      reason: 'Reviewed the source and approved only this wording.',
    };
    assert.equal(
      (await request(url + '/review', decision, actor('author'))).status,
      403,
    );
    assert.equal(
      (await request(url + '/review', decision, actor('agent', 'agent')))
        .status,
      404,
    );
    assert.equal(
      (
        await request(
          url + '/review',
          { ...decision, reason: 'short' },
          actor('reviewer'),
        )
      ).status,
      400,
    );
    const approved = await request(
      url + '/review',
      decision,
      actor('reviewer'),
    );
    assert.equal(approved.status, 200);
    assert.equal(approved.body.status, 'reviewed');
    assert.equal(approved.body.review.actor, 'reviewer');
    assert.equal(approved.body.review.content_sha256, created.content_sha256);
    assert.equal(
      (await request(url + '/send', { version: 3 }, actor('reviewer'))).status,
      503,
    );
    const state = (await request('/state', undefined, actor('reviewer'))).body;
    assert.equal(state.external_delivery_enabled, false);
    assert.equal(state.audit_valid, true);
    assert.equal(state.audit.length, 3);
  }));
test('visitors cannot forge a named approval and cross-tenant ids are not discoverable', () =>
  fixture(async (request) => {
    const sample = (await request('/drafts', input)).body;
    await request(`/drafts/${sample.id}/submit`, { version: 1 });
    assert.equal(
      (
        await request(
          `/drafts/${sample.id}/review`,
          {
            version: 2,
            decision: 'approve_content',
            reason: 'Forged header approval must fail',
          },
          {
            'x-nahashield-role': 'insurer_admin',
            'x-nahashield-user-id': 'fake',
          },
        )
      ).status,
      403,
    );
    assert.equal(
      (await request(`/drafts/${sample.id}/send`, { version: 2 })).status,
      409,
    );
    const privateDraft = (await request('/drafts', input, actor('owner'))).body;
    assert.equal(
      (
        await request(
          `/drafts/${privateDraft.id}/submit`,
          { version: 1 },
          actor('other', 'insurer_admin', 'tenant_B'),
        )
      ).status,
      404,
    );
    assert.equal(
      (await request('/drafts', input, { authorization: 'Bearer forged' }))
        .status,
      401,
    );
  }));
test('request-changes returns content for author revision without carrying old approval', () =>
  fixture(async (request) => {
    const draft = (await request('/drafts', input, actor('author'))).body;
    const url = `/drafts/${draft.id}`;
    await request(url + '/submit', { version: 1 }, actor('author'));
    assert.equal(
      (
        await request(
          url + '/review',
          {
            version: 2,
            decision: 'request_changes',
            reason: 'Please add the missing source reference.',
          },
          actor('reviewer'),
        )
      ).body.status,
      'changes_requested',
    );
    const revised = await request(
      url + '/revise',
      { ...input, title: 'Revised source request', version: 3 },
      actor('author'),
    );
    assert.equal(revised.body.status, 'draft');
    assert.equal(revised.body.review, undefined);
    assert.equal(revised.body.version, 4);
  }));
test('invoice totals are recomputed and role permissions block evidence-adjacent finance drafts', () =>
  fixture(async (request) => {
    const invoice = {
      ...input,
      kind: 'invoice',
      invoice: {
        lines: [
          { description: 'Contract service', quantity: 2, unit_cents: 10001 },
        ],
        tax_basis_points: 1500,
      },
      invoice_totals: { total_cents: 1 },
    };
    const created = await request(
      '/drafts',
      invoice,
      actor('finance', 'finance'),
    );
    assert.equal(created.status, 201);
    assert.deepEqual(created.body.invoice_totals, {
      subtotal_cents: 20002,
      tax_cents: 3000,
      total_cents: 23002,
    });
    assert.equal(
      (await request('/drafts', invoice, actor('investigator', 'investigator')))
        .status,
      403,
    );
    assert.equal(
      (
        await request(
          '/state',
          undefined,
          actor('investigator', 'investigator'),
        )
      ).body.drafts.length,
      0,
    );
    assert.equal(
      (
        await request(
          '/drafts',
          {
            ...invoice,
            invoice: { ...invoice.invoice, tax_basis_points: 10100 },
          },
          actor('finance', 'finance'),
        )
      ).status,
      400,
    );
  }));
test('unsafe wording, overlong input and missing idempotency are rejected without saving', () =>
  fixture(async (request) => {
    assert.equal(
      (
        await request('/drafts', {
          ...input,
          body: 'We have submitted an STR about your claim.',
        })
      ).status,
      400,
    );
    assert.equal(
      (await request('/drafts', { ...input, body: 'x'.repeat(20001) })).status,
      400,
    );
    assert.equal(
      (await request('/drafts', input, { 'idempotency-key': '' })).status,
      400,
    );
    assert.equal((await request('/state')).body.drafts.length, 0);
  }));
test('bank imports persist proposed matches but never book cash or duplicate a statement', () =>
  fixture(async (request) => {
    const payload = {
      label: 'Synthetic bank batch',
      statement_csv: csv('BANK1'),
      expected_csv: csv('EXPECTED1'),
    };
    const result = await request(
      '/bank-imports',
      payload,
      actor('finance', 'finance'),
    );
    assert.equal(result.status, 201);
    assert.equal(result.body.proposals[0].status, 'proposed');
    assert.equal(result.body.ledger_updated, false);
    assert.equal(
      (await request('/bank-imports', payload, actor('finance', 'finance')))
        .status,
      409,
    );
    assert.equal(
      (
        await request(
          '/bank-imports',
          { ...payload, statement_csv: csv('BANK1', 'CHANGED') },
          actor('finance', 'finance'),
        )
      ).status,
      409,
    );
    const reusedExpected = await request(
      '/bank-imports',
      { ...payload, statement_csv: csv('BANK2') },
      actor('finance', 'finance'),
    );
    assert.equal(reusedExpected.status, 201);
    assert.equal(reusedExpected.body.proposals[0].status, 'ambiguous');
    assert.equal(reusedExpected.body.proposals[0].expected_id, null);
    assert.equal(
      (
        await request(
          '/bank-imports',
          payload,
          actor('investigator', 'investigator'),
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await request(
          '/state',
          undefined,
          actor('investigator', 'investigator'),
        )
      ).body.batches.length,
      0,
    );
  }));
test('malformed bank input is atomic: no partial import or successful audit event', () =>
  fixture(async (request) => {
    assert.equal(
      (
        await request('/bank-imports', {
          label: 'Invalid synthetic batch',
          statement_csv: csv('BANK1'),
          expected_csv: 'wrong',
        })
      ).status,
      400,
    );
    const state = (await request('/state')).body;
    assert.equal(state.batches.length, 0);
    assert.equal(state.audit.length, 0);
  }));

test('dispatch manifests bind an accessible reviewed source on the server, not just in the UI', () =>
  fixture(async (request) => {
    const dispatch = {
      ...input,
      kind: 'dispatch',
      case_ref: 'made-up-id',
      source_document: { id: 'made-up-id', version: 1, content_sha256: 'fake' },
    };
    assert.equal(
      (await request('/drafts', dispatch, actor('author'))).status,
      400,
    );
    const source = (
      await request('/drafts', { ...input, kind: 'document' }, actor('author'))
    ).body;
    assert.equal(
      (
        await request(
          '/drafts',
          { ...dispatch, case_ref: source.id },
          actor('author'),
        )
      ).status,
      400,
    );
    await request(
      `/drafts/${source.id}/submit`,
      { version: 1 },
      actor('author'),
    );
    await request(
      `/drafts/${source.id}/review`,
      {
        version: 2,
        decision: 'approve_content',
        reason: 'Verified this sample draft wording only.',
      },
      actor('reviewer'),
    );
    const created = await request(
      '/drafts',
      { ...dispatch, case_ref: source.id },
      actor('author'),
    );
    assert.equal(created.status, 201);
    assert.deepEqual(created.body.source_document, {
      id: source.id,
      version: 3,
      content_sha256: source.content_sha256,
    });
    assert.equal(
      (
        await request(
          '/drafts',
          { ...dispatch, case_ref: source.id },
          actor('other', 'insurer_admin', 'tenant_B'),
        )
      ).status,
      400,
    );
  }));
