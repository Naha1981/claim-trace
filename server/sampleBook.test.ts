// The sample book: twelve fictional claims a stranger can load in one click,
// in their own organisation, and clear again before importing a real file.

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { sampleBook, SAMPLE_REFS, SAMPLE_STORIES, isSampleRef, sampleBookRoutes } from './sampleBook';
import { claimRoutingRoutes, resetClaimRouting, disableClaimRoutingPersistence, forgetClaims, assessmentPassesIdle } from './claimRouting';
import type { ClaimPreviewRecord } from '../src/lib/engine/types';

const NOW = '2026-12-19T18:00:00.000Z';

/** The routing harness, copied in shape from claimRouting.test.ts: real routes, in memory. */
async function routing(claims: ClaimPreviewRecord[]) {
  resetClaimRouting(); disableClaimRoutingPersistence();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: 'ten_a', user_id: `usr_${role}`, email: `${role}@synthetic.test` } };
    next();
  });
  app.use('/r', claimRoutingRoutes({ workspace: () => 'ws_a', claims: () => claims, now: () => NOW, env: {}, scenarios: () => false }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/r`;
  const call = async (path: string) => {
    const res = await fetch(base + path, { headers: { 'x-test-role': 'claims_manager' } });
    return { status: res.status, body: await res.json() as any };
  };
  return { call, close: () => srv.close(), drain: () => assessmentPassesIdle() };
}

test('the sample book is twelve unmistakable fictional claims', () => {
  const book = sampleBook(NOW);
  assert.equal(book.length, 12);
  assert.deepEqual(book.map((c) => c.claim_id), SAMPLE_REFS);
  for (const c of book) {
    assert.ok(c.claim_id.startsWith('SAMPLE-'), 'every reference starts SAMPLE-');
    assert.match(c.deceased_alias, /^Sample Claimant \d+$/, 'every name says it is a sample');
    assert.equal(c.status, 'SAMPLE_BOOK');
    assert.ok(c.routing_source, 'every row carries the columns the rules read');
    assert.equal(isSampleRef(c.claim_id), true);
  }
  assert.equal(Object.keys(SAMPLE_STORIES).length, 12);
});

test('the book lands three red, three amber, three green and three not fully assessed', async () => {
  const h = await routing(sampleBook(NOW));
  try {
    const o0 = await h.call('/overview');
    assert.equal(o0.status, 200);
    await h.drain();
    const o = await h.call('/overview');
    assert.equal(o.status, 200);
    assert.deepEqual(o.body.metrics.counts, { red: 3, amber: 3, green: 3, not_assessed: 3 });
    assert.equal(o.body.metrics.total, 12);
    // The rand exposure is the stored amount on each claim, added up, and every claim has one.
    const all = o.body.claims.reduce((t: number, c: any) => t + c.amount_cents, 0);
    const byLight = Object.values(o.body.metrics.value_cents as Record<string, number>).reduce((t, v) => t + v, 0);
    assert.equal(byLight, all);
    assert.ok(all > 0, 'the sample book carries real rand amounts');
    // Each light opens exactly its own claims.
    for (const light of ['red', 'amber', 'green', 'not_assessed']) {
      const filtered = await h.call(`/overview?route=${light}`);
      assert.equal(filtered.body.claims.length, 3, `${light} opens three claims`);
      assert.ok(filtered.body.claims.every((c: any) => c.light === light));
    }
  } finally { h.close(); }
});

test('the lights come from the rules, not from a stored answer', async () => {
  const h = await routing(sampleBook(NOW));
  try {
    await h.call('/overview');
    await h.drain(); // the lights come from the pass's assessments, which run off the request path
    const o = await h.call('/overview');
    const refs = (light: string) => o.body.claims.filter((c: any) => c.light === light).map((c: any) => c.claim_ref).sort();
    assert.deepEqual(refs('red'), ['SAMPLE-01', 'SAMPLE-02', 'SAMPLE-03']);
    assert.deepEqual(refs('amber'), ['SAMPLE-04', 'SAMPLE-05', 'SAMPLE-06']);
    assert.deepEqual(refs('green'), ['SAMPLE-07', 'SAMPLE-08', 'SAMPLE-09']);
    assert.deepEqual(refs('not_assessed'), ['SAMPLE-10', 'SAMPLE-11', 'SAMPLE-12']);
    // The red ones are red for a stated rule, and the not-assessed ones say what could not run.
    const red = await h.call('/claims/SAMPLE-01');
    assert.deepEqual(red.body.assessment.counted_hard, ['H-02']);
    const gap = await h.call('/claims/SAMPLE-10');
    const s1 = gap.body.assessment.checks.find((c: any) => c.rule_id === 'S-01');
    assert.match(s1.detail, /No document was supplied/);
  } finally { h.close(); }
});

test('removing the sample book takes its claims and their tiles away', async () => {
  const claims = sampleBook(NOW);
  const h = await routing(claims);
  try {
    assert.equal((await h.call('/overview')).body.metrics.total, 12);
    // What the DELETE route does once the store has removed the rows.
    claims.splice(0, claims.length);
    forgetClaims('ws_a', SAMPLE_REFS);
    const after = await h.call('/overview');
    assert.equal(after.body.metrics.total, 0);
    assert.deepEqual(after.body.metrics.counts, { red: 0, amber: 0, green: 0, not_assessed: 0 });
  } finally { h.close(); }
});

/** A store that behaves like the real one for these two calls. */
function fakeStore(initial: ClaimPreviewRecord[]) {
  const state = { claims_preview: [...initial] };
  return {
    state,
    getSnapshot: () => ({ claims_preview: state.claims_preview, ledger_entries: [] }),
    async addUploadedClaims(p: { claims: ClaimPreviewRecord[] }) { state.claims_preview = [...p.claims, ...state.claims_preview]; },
    async removeClaims(refs: string[]) {
      const set = new Set(refs);
      const n = state.claims_preview.filter((c) => set.has(c.claim_id)).length;
      state.claims_preview = state.claims_preview.filter((c) => !set.has(c.claim_id));
      return n;
    },
  };
}

async function routeHarness(initial: ClaimPreviewRecord[]) {
  const store = fakeStore(initial);
  const removed: string[][] = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role: 'insurer_admin', tenant_id: 'ten_a', user_id: 'usr_a', email: 'a@b.test' } };
    next();
  });
  app.use('/api/intake', sampleBookRoutes(() => store as never, () => true, (refs) => removed.push(refs)));
  app.use((err: { message?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(500).json({ error: String(err?.message ?? err) }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/intake`;
  const call = async (method: string) => {
    const res = await fetch(`${base}/sample-book`, { method });
    return { status: res.status, body: await res.json() as any };
  };
  return { call, store, removed, close: () => srv.close() };
}

test('loading the sample book twice does not double it', async () => {
  const h = await routeHarness([]);
  try {
    const first = await h.call('POST');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.added, 12);
    assert.equal(h.store.state.claims_preview.length, 12);
    const second = await h.call('POST');
    assert.equal(second.body.added, 0);
    assert.equal(second.body.already_loaded, true);
    assert.equal(h.store.state.claims_preview.length, 12, 'still twelve claims, not twenty-four');
  } finally { h.close(); }
});

test('removing the sample book never touches a claim from the insurer own file', async () => {
  const imported: ClaimPreviewRecord = {
    claim_id: 'IMP-001', policy_ref: 'POL-1', deceased_alias: 'A Person', submitted_at: NOW,
    death_to_reg_days: 0, inception_to_death_days: 0, bi1663_box24_word_of_mouth: false, living_person_signal: false,
    dha_office_outlier: false, certifier_cluster_id: null, parlour_name: 'P', voluntary_parlour_elected: false,
    avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: 10_000, has_dispute_notice: false,
    dispute_opened_at: null, dispute_reason: null, status: 'UPLOADED_SAMPLE',
  };
  const h = await routeHarness([imported]);
  try {
    await h.call('POST');
    assert.equal(h.store.state.claims_preview.length, 13);
    const del = await h.call('DELETE');
    assert.equal(del.body.removed, 12);
    assert.deepEqual(h.store.state.claims_preview.map((c) => c.claim_id), ['IMP-001'], 'the imported claim is still there');
    assert.equal(h.removed.length, 1);
    assert.ok(h.removed[0].every((r) => r.startsWith('SAMPLE-')));
    // Removing when there is nothing to remove is a calm no-op.
    const again = await h.call('DELETE');
    assert.equal(again.body.removed, 0);
    assert.equal(h.store.state.claims_preview.length, 1);
  } finally { h.close(); }
});

test('a signed-out caller cannot load the sample book', async () => {
  const store = fakeStore([]);
  const app = express();
  app.use(express.json());
  app.use('/api/intake', sampleBookRoutes(() => store as never, () => true));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/intake`;
  try {
    const res = await fetch(`${base}/sample-book`, { method: 'POST' });
    assert.equal(res.status, 401);
    assert.equal(store.state.claims_preview.length, 0, 'nothing was written');
  } finally { srv.close(); }
});

test('a real claim whose reference matches the SAMPLE- pattern survives removing the sample book', async () => {
  // The insurer's own claim, deliberately named to look like a sample one. It
  // carries no sample provenance, so the sample book must never delete it.
  const real: ClaimPreviewRecord = {
    claim_id: 'SAMPLE-99', policy_ref: 'POL-REAL-1', deceased_alias: 'A Real Person', submitted_at: NOW,
    death_to_reg_days: 0, inception_to_death_days: 0, bi1663_box24_word_of_mouth: false, living_person_signal: false,
    dha_office_outlier: false, certifier_cluster_id: null, parlour_name: 'Real Parlour', voluntary_parlour_elected: false,
    avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: 12_345, has_dispute_notice: false,
    dispute_opened_at: null, dispute_reason: null, status: 'UPLOADED_SAMPLE',
    routing_source: { product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: '62000123456', phone: '0821119999', beneficiary_name: 'Real Beneficiary', claim_date: '2026-06-01', policy_inception_date: '2022-01-01', death_registered_date: '2026-06-04', informant: 'Medical practitioner', document_ref: 'DOC-REAL-1' },
  };
  assert.equal(real.sample_book, undefined, 'the imported claim carries no sample provenance');

  const h = await routeHarness([real]);
  try {
    const load = await h.call('POST');
    assert.equal(load.body.added, 12);
    assert.equal(h.store.state.claims_preview.length, 13);
    assert.equal(h.store.state.claims_preview.filter((c) => c.sample_book === true).length, 12);

    const del = await h.call('DELETE');
    assert.equal(del.body.removed, 12);
    assert.deepEqual(h.store.state.claims_preview.map((c) => c.claim_id), ['SAMPLE-99'], 'the real claim is still there');
    assert.equal(h.store.state.claims_preview[0].deceased_alias, 'A Real Person');
    assert.equal(h.store.state.claims_preview[0].claim_amount, 12_345);
    assert.deepEqual(h.removed[0].sort(), SAMPLE_REFS.slice().sort());

    const again = await h.call('POST');
    assert.equal(again.body.added, 12);
    assert.equal(h.store.state.claims_preview.length, 13);
  } finally { h.close(); }
});

test('the sample rows themselves carry the provenance flag', () => {
  for (const c of sampleBook(NOW)) assert.equal(c.sample_book, true, `${c.claim_id} is marked as sample data`);
});

test('insurer-mode installations refuse the sample book load; synthetic ones still load', async () => {
  async function mount(synthetic: boolean) {
    const store = fakeStore([]);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role: 'insurer_admin', tenant_id: 'ten_a', user_id: 'usr_a', email: 'a@b.test' } };
      next();
    });
    app.use('/api/intake', sampleBookRoutes(() => store as never, () => true, undefined, undefined, () => synthetic));
    const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/intake`;
    return { store, close: () => srv.close(), post: async () => { const res = await fetch(`${base}/sample-book`, { method: 'POST' }); return { status: res.status, body: await res.json() as any }; } };
  }
  const insurer = await mount(false);
  try {
    const refused = await insurer.post();
    assert.equal(refused.status, 403, JSON.stringify(refused.body));
    assert.equal(refused.body.code, 'SYNTHETIC_ONLY');
    assert.match(refused.body.error, /synthetic demo installation/i, 'the refusal says why, plainly');
    assert.equal(insurer.store.state.claims_preview.length, 0, 'nothing was processed or written');
  } finally { insurer.close(); }
  const demo = await mount(true);
  try {
    const loaded = await demo.post();
    assert.equal(loaded.status, 200, JSON.stringify(loaded.body));
    assert.equal(loaded.body.added, 12);
    assert.equal(demo.store.state.claims_preview.length, 12, 'a synthetic installation still loads the book');
  } finally { demo.close(); }
});

test('seeding on load receives only the rows that load just added', async () => {
  const imported: ClaimPreviewRecord = {
    claim_id: 'IMP-001', policy_ref: 'POL-1', deceased_alias: 'A Person', submitted_at: NOW,
    death_to_reg_days: 0, inception_to_death_days: 0, bi1663_box24_word_of_mouth: false, living_person_signal: false,
    dha_office_outlier: false, certifier_cluster_id: null, parlour_name: 'P', voluntary_parlour_elected: false,
    avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: 10_000, has_dispute_notice: false,
    dispute_opened_at: null, dispute_reason: null, status: 'UPLOADED_SAMPLE',
  };
  const store = fakeStore([imported]);
  const seeded: string[][] = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role: 'insurer_admin', tenant_id: 'ten_a', user_id: 'usr_a', email: 'a@b.test' } };
    next();
  });
  app.use('/api/intake', sampleBookRoutes(() => store as never, () => true, undefined, (_tenant, claims) => seeded.push(claims.map((c) => c.claim_id)), () => true));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/intake`;
  try {
    const res = await fetch(`${base}/sample-book`, { method: 'POST' });
    assert.equal(res.status, 200);
    assert.equal(seeded.length, 1, 'the seeder ran once');
    assert.deepEqual(seeded[0].slice().sort(), SAMPLE_REFS.slice().sort(), 'only the twelve just-added sample rows');
    assert.ok(!seeded[0].includes('IMP-001'), 'the pre-existing preview claim is never passed to the seeder');
    // A second load adds nothing, so the seeder does not run again.
    const again = await fetch(`${base}/sample-book`, { method: 'POST' });
    assert.equal(again.status, 200);
    assert.equal(seeded.length, 1, 'no rows added, no seeding');
  } finally { srv.close(); }
});
