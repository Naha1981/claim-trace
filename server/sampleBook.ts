// A sample book a stranger can load in one click, inside their own organisation.
//
// Twelve fictional claims, created through the same rules every other claim goes
// through: nothing here forces a light. The spread is the one we proved: three
// red, three amber, three green, three not fully assessed.
//
// Every row is unmistakable sample data: the claim reference starts SAMPLE-, the
// name is "Sample Claimant n", and the screens label it. A real insurer can
// remove the whole book in one click, and removing it never touches a claim that
// came from their own file. The book is written into the caller's workspace only,
// so it is invisible to every other organisation.

import express from 'express';
import { authUserOf } from './auth';
import type { ClaimPreviewRecord, ClaimRoutingSource } from '../src/lib/engine/types';
import { UPLOAD_ROLES, type StoreLike } from './uploadStore';

export const SAMPLE_PREFIX = 'SAMPLE-';
/** The claim references this module creates, in order. */
export const SAMPLE_REFS = Array.from({ length: 12 }, (_, i) => `${SAMPLE_PREFIX}${String(i + 1).padStart(2, '0')}`);

export const isSampleRef = (ref: string) => ref.startsWith(SAMPLE_PREFIX);

/** Rand per claim: R26 000 to R37 000, the same scale as the built-in routing scenarios. */
const amountCents = (i: number) => 2_600_000 + (i - 1) * 100_000;

type Spec = {
  /** What this row is for, in the stranger's own words. */
  story: string;
  routing: ClaimRoutingSource;
  /** Set when the row carries a book flag (a registration office outlier, an agent pattern). */
  dha_office_outlier?: boolean;
  agent_churn_flag?: boolean;
  living_person_signal?: boolean;
};

/**
 * Twelve rows. Each one is a case an insurer would recognise, and each lands on
 * its light because a rule fired or a required check could not run.
 */
const SPECS: Spec[] = [
  // --- Red: an approved hard rule fires on the row itself ---------------------
  {
    story: 'Natural death two months into a six-month waiting period',
    routing: { product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: '62000000001', phone: '0820000101', beneficiary_name: 'Sample Beneficiary 1', claim_date: '2026-08-01', policy_inception_date: '2026-06-01', death_registered_date: '2026-08-06', informant: 'Medical practitioner', doctor: 'Dr Sample A', document_ref: 'DOC-SAMPLE-01' },
  },
  {
    story: 'The same bank account as another policy in the book',
    routing: { product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: '62000099999', phone: '0820000102', beneficiary_name: 'Sample Beneficiary 2', claim_date: '2026-07-10', policy_inception_date: '2023-05-01', death_registered_date: '2026-07-14', informant: 'Medical practitioner', doctor: 'Dr Sample B', document_ref: 'DOC-SAMPLE-02' },
  },
  {
    story: 'The same bank account as the claim above',
    routing: { product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: '62000099999', phone: '0820000103', beneficiary_name: 'Sample Beneficiary 3', claim_date: '2026-07-22', policy_inception_date: '2022-09-01', death_registered_date: '2026-07-26', informant: 'Medical practitioner', doctor: 'Dr Sample C', document_ref: 'DOC-SAMPLE-03' },
  },
  // --- Amber: one approved soft indicator each --------------------------------
  {
    story: 'The death was reported by word of mouth',
    routing: { product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: '62000000004', phone: '0820000104', beneficiary_name: 'Sample Beneficiary 4', claim_date: '2026-06-12', policy_inception_date: '2023-02-01', death_registered_date: '2026-06-16', informant: 'Word of mouth', doctor: 'Dr Sample D', document_ref: 'DOC-SAMPLE-04' },
  },
  {
    story: 'Registered 80 days after the death, with no reason on the file',
    routing: { product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: '62000000005', phone: '0820000105', beneficiary_name: 'Sample Beneficiary 5', claim_date: '2026-08-01', policy_inception_date: '2021-11-01', death_registered_date: '2026-10-20', informant: 'Medical practitioner', doctor: 'Dr Sample E', document_ref: 'DOC-SAMPLE-05' },
  },
  {
    story: 'The same certifying doctor as the claim above',
    routing: { product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: '62000000006', phone: '0820000106', beneficiary_name: 'Sample Beneficiary 6', claim_date: '2026-09-02', policy_inception_date: '2020-03-01', death_registered_date: '2026-09-05', informant: 'Medical practitioner', doctor: 'Dr Sample E', document_ref: 'DOC-SAMPLE-06' },
  },
  // --- Green: every required check ran and nothing flagged --------------------
  {
    story: 'Nothing flagged, every required check ran',
    routing: { product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: '62000000007', phone: '0820000107', beneficiary_name: 'Sample Beneficiary 7', claim_date: '2026-05-04', policy_inception_date: '2022-01-01', death_registered_date: '2026-05-07', informant: 'Medical practitioner', doctor: 'Dr Sample F', document_ref: 'DOC-SAMPLE-07' },
  },
  {
    story: 'Nothing flagged, every required check ran',
    routing: { product_code: 'SYN-FUN-PLUS', cause_of_death: 'Natural causes', bank_account: '62000000008', phone: '0820000108', beneficiary_name: 'Sample Beneficiary 8', claim_date: '2026-05-19', policy_inception_date: '2022-04-01', death_registered_date: '2026-05-21', informant: 'Medical practitioner', doctor: 'Dr Sample G', document_ref: 'DOC-SAMPLE-08' },
  },
  {
    story: 'An accidental death, covered from the start, nothing else flagged',
    routing: { product_code: 'SYN-FUN-STD', cause_of_death: 'Motor vehicle accident', bank_account: '62000000009', phone: '0820000109', beneficiary_name: 'Sample Beneficiary 9', claim_date: '2026-06-02', policy_inception_date: '2026-04-01', death_registered_date: '2026-06-05', informant: 'Medical practitioner', doctor: 'Dr Sample H', document_ref: 'DOC-SAMPLE-09' },
  },
  // --- Not fully assessed: no document, so the document check cannot run ------
  {
    story: 'No document was supplied with the claim',
    routing: { product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: '62000000010', phone: '0820000110', beneficiary_name: 'Sample Beneficiary 10', claim_date: '2026-07-01', policy_inception_date: '2022-08-01', death_registered_date: '2026-07-04', informant: 'Medical practitioner', doctor: 'Dr Sample I' },
  },
  {
    story: 'No document was supplied with the claim',
    routing: { product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: '62000000011', phone: '0820000111', beneficiary_name: 'Sample Beneficiary 11', claim_date: '2026-07-15', policy_inception_date: '2023-10-01', death_registered_date: '2026-07-18', informant: 'Medical practitioner', doctor: 'Dr Sample J' },
  },
  {
    story: 'No document was supplied with the claim',
    routing: { product_code: 'SYN-FUN-PLUS', cause_of_death: 'Natural causes', bank_account: '62000000012', phone: '0820000112', beneficiary_name: 'Sample Beneficiary 12', claim_date: '2026-08-11', policy_inception_date: '2022-12-01', death_registered_date: '2026-08-14', informant: 'Medical practitioner', doctor: 'Dr Sample K' },
  },
];

/** The twelve rows, as stored claims. Nothing is assessed here; the rules do that. */
export function sampleBook(nowIso: string): ClaimPreviewRecord[] {
  return SPECS.map((s, i) => {
    const n = i + 1;
    const ref = `${SAMPLE_PREFIX}${String(n).padStart(2, '0')}`;
    return {
      claim_id: ref,
      policy_ref: `POL-${ref}`,
      deceased_alias: `Sample Claimant ${n}`,
      submitted_at: nowIso,
      death_to_reg_days: 0,
      inception_to_death_days: 0,
      bi1663_box24_word_of_mouth: /word of mouth/i.test(s.routing.informant ?? ''),
      living_person_signal: s.living_person_signal ?? false,
      dha_office_outlier: s.dha_office_outlier ?? false,
      certifier_cluster_id: null,
      parlour_name: `Sample Funeral Parlour ${n}`,
      voluntary_parlour_elected: false,
      avs_r_status: 'UNVERIFIED',
      agent_churn_flag: s.agent_churn_flag ?? false,
      claim_amount: amountCents(n) / 100,
      has_dispute_notice: false,
      dispute_opened_at: null,
      dispute_reason: null,
      status: 'SAMPLE_BOOK',
      // Provenance: this row is ClaimTrace's own sample data. The sample book is
      // cleared by this flag and never by the reference string.
      sample_book: true,
      routing_source: { ...s.routing },
    } as ClaimPreviewRecord;
  });
}

/** What each row is there to show, for the screen and for the test. */
export const SAMPLE_STORIES: Record<string, string> = Object.fromEntries(SAMPLE_REFS.map((ref, i) => [ref, SPECS[i].story]));

/** Who may load or clear the sample book: the same people who may add claims from a file. */
function caller(req: express.Request, res: express.Response, loginOn: () => boolean) {
  if (!loginOn()) { res.status(403).json({ error: 'Loading sample data needs sign-in, and sign-in is off on this server.', code: 'LOGIN_OFF' }); return null; }
  const user = authUserOf(req)?.user;
  if (!user) { res.status(401).json({ error: 'Sign in to load the sample book into your organisation.', code: 'SIGN_IN_REQUIRED' }); return null; }
  if (!UPLOAD_ROLES.has(user.role)) { res.status(403).json({ error: 'Your role cannot add claims. Ask your administrator or a claims manager.', code: 'ROLE_NOT_ALLOWED' }); return null; }
  return user;
}

export function sampleBookRoutes(getStore: () => StoreLike, loginOn: () => boolean, onRemoved?: (refs: string[]) => void, onLoaded?: (tenantId: string, claims: ClaimPreviewRecord[]) => void, syntheticOnly?: () => boolean): express.Router {
  const r = express.Router();

  // Load the book. Pressing it twice adds nothing: the book is the same twelve rows.
  r.post('/sample-book', async (req, res, next) => {
    try {
      const user = caller(req, res, loginOn); if (!user) return;
      // Sample data exists only on a synthetic installation. On a real insurer
      // installation the load is refused outright - nothing is processed.
      if (syntheticOnly && !syntheticOnly()) {
        res.status(403).json({ error: 'Sample data can only be loaded on a synthetic demo installation. This installation holds real insurer data, so nothing was loaded.', code: 'SYNTHETIC_ONLY' });
        return;
      }
      const store = getStore();
      const snapshot = store.getSnapshot().claims_preview;
      const present = new Set(snapshot.map((c) => c.claim_id));
      const alreadySeeded = new Set(snapshot.filter((c) => c.sample_book === true).map((c) => c.claim_id));
      const missing = sampleBook(new Date().toISOString()).filter((c) => !alreadySeeded.has(c.claim_id) && !present.has(c.claim_id));
      if (!missing.length) {
        res.json({ ok: true, added: 0, already_loaded: true, claims: SAMPLE_REFS, note: 'The sample book is already in this workspace. Nothing was added twice.' });
        return;
      }
      await store.addUploadedClaims({ claims: missing, ledger: [], actor_role: user.role, actor_id: user.user_id, file_name: 'Sample book (fictional)' });
      // Statuses live on the records from creation: assess only the rows this load just
      // added, exactly as every later read (signed-in or visitor) will find them. Rows
      // already in the preview are the organisation's own claims and are never seeded here.
      try { onLoaded?.(user.tenant_id, missing); } catch { /* routing state is rebuilt on the next read */ }
      res.json({ ok: true, added: missing.length, already_loaded: false, claims: missing.map((c) => c.claim_id), note: 'Sample book loaded. These twelve claims are fictional and belong to your organisation only.' });
    } catch (e) { next(e); }
  });

  // Clear the book. Only rows this module created are removed; a claim from the
  // insurer's own file is never touched, whatever its status.
  r.delete('/sample-book', async (req, res, next) => {
    try {
      const user = caller(req, res, loginOn); if (!user) return;
      const store = getStore();
      // Only rows ClaimTrace itself created as sample data. A claim from the
      // insurer's own file is never named here, whatever its reference looks like.
      const present = store.getSnapshot().claims_preview.filter((c) => c.sample_book === true).map((c) => c.claim_id);
      if (!present.length) { res.json({ ok: true, removed: 0, note: 'There is no sample book in this workspace.' }); return; }
      if (!store.removeClaims) { res.status(503).json({ error: 'This server cannot remove claims, so the sample book cannot be cleared here.', code: 'REMOVE_UNAVAILABLE' }); return; }
      const removed = await store.removeClaims(present);
      onRemoved?.(present);
      res.json({ ok: true, removed, claims: present, note: 'Sample book removed. Claims from your own file were not touched.' });
    } catch (e) { next(e); }
  });

  return r;
}
