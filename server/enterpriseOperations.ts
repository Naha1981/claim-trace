import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { authUserOf } from './auth';
import {
  bindActorIdentity,
  safeIdempotency,
  sampleTenant,
  type ReplayRecord,
} from './apiSafety';
import { DurableApiState } from './durableApiState';
import {
  invoiceTotals,
  parseBankCsv,
  proposeBankMatches,
} from '../src/lib/engine/enterpriseOperations';
import { lintOutboundMessage } from '../src/lib/engine/lint';
import type {
  BankBatch,
  DraftInput,
  DraftKind,
  OperationsDraft,
  OperationsEvent,
} from '../src/lib/enterprise/types';

type Workspace = {
  drafts: OperationsDraft[];
  batches: BankBatch[];
  audit: OperationsEvent[];
};
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const permitted: Record<DraftKind | 'bank', string[]> = {
  inquiry: [
    'assessor',
    'claims_manager',
    'investigator',
    'senior_investigator',
    'compliance',
    'legal',
  ],
  legal: ['legal', 'head_of_recoveries', 'senior_investigator'],
  dispatch: ['claims_manager', 'compliance', 'legal'],
  invoice: ['finance', 'head_of_recoveries'],
  document: [
    'claims_manager',
    'investigator',
    'senior_investigator',
    'compliance',
    'legal',
    'finance',
  ],
  bank: ['finance', 'head_of_recoveries'],
};
const reviewers: Record<DraftKind, string[]> = {
  inquiry: ['claims_manager', 'compliance'],
  legal: ['legal'],
  dispatch: ['compliance', 'legal'],
  invoice: ['finance'],
  document: ['claims_manager', 'compliance', 'legal', 'finance'],
};
function subject(req: express.Request) {
  const auth = authUserOf(req);
  // Tenant authority is provided by application middleware, never request headers.
  return auth
    ? {
        tenant_id: `account:${auth.user.tenant_id}`,
        user_id: auth.user.user_id,
        role: auth.user.role,
        named: auth.via === 'token',
      }
    : {
        tenant_id: `sample:${sampleTenant(req) || ''}`,
        user_id: 'sample-visitor',
        role: 'visitor',
        named: false,
      };
}
function allowed(req: express.Request, kind: DraftKind | 'bank') {
  const s = subject(req);
  return s.named
    ? s.role === 'insurer_admin' || permitted[kind].includes(s.role)
    : Boolean(sampleTenant(req) && sampleTenant(req) !== 'original');
}
function cleanDraft(body: unknown): DraftInput {
  const value = body as DraftInput;
  if (
    !value ||
    !['inquiry', 'legal', 'dispatch', 'invoice', 'document'].includes(
      value.kind,
    )
  )
    throw Error('Unknown draft kind.');
  for (const [field, min, max] of [
    ['title', 3, 160],
    ['case_ref', 1, 100],
    ['body', 20, 20000],
  ] as const) {
    if (
      typeof value[field] !== 'string' ||
      value[field].trim().length < min ||
      value[field].length > max
    )
      throw Error(`${field} must contain ${min}–${max} characters.`);
  }
  if (!['internal', 'email', 'whatsapp', 'print'].includes(value.channel))
    throw Error('Unknown document channel.');
  if (
    ['inquiry', 'dispatch'].includes(value.kind) &&
    !lintOutboundMessage(value.body).ok
  )
    throw Error(
      'Message wording contains restricted investigation terminology. Revise it before saving.',
    );
  let invoice;
  if (value.kind === 'invoice') {
    invoiceTotals(value.invoice!);
    invoice = {
      lines: value.invoice!.lines.map((line) => ({
        description: line.description.trim(),
        quantity: line.quantity,
        unit_cents: line.unit_cents,
      })),
      tax_basis_points: value.invoice!.tax_basis_points,
    };
  }
  return {
    kind: value.kind,
    title: value.title.trim(),
    case_ref: value.case_ref.trim(),
    body: value.body.trim(),
    channel: value.channel,
    ...(invoice ? { invoice } : {}),
  };
}
export function enterpriseOperationsRoutes(options: { database: string }) {
  const workspaces = new Map<string, Workspace>();
  const idem = new Map<string, ReplayRecord>();
  const durable = new DurableApiState(
    options.database,
    'enterprise-operations-v1',
    { workspaces, idem },
  );
  const router = express.Router() as express.Router & {
    closeStore: () => void;
  };
  router.closeStore = () => durable.close();
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (
      !authUserOf(req) &&
      (!sampleTenant(req) || sampleTenant(req) === 'original')
    )
      return res
        .status(401)
        .json({
          error: 'An isolated sample workspace or a named sign-in is required.',
        });
    next();
  });
  router.use(
    durable.middleware,
    bindActorIdentity,
    safeIdempotency(idem, subject),
  );
  const state = (req: express.Request) =>
    workspaces.get(subject(req).tenant_id) || {
      drafts: [],
      batches: [],
      audit: [],
    };
  function save(
    req: express.Request,
    value: Workspace,
    action: string,
    object_id: string,
    version = 1,
  ) {
    const { user_id, tenant_id } = subject(req);
    const event = {
      id: randomUUID(),
      at: new Date().toISOString(),
      actor: user_id,
      action,
      object_id,
      version,
      prev_hash: value.audit.at(-1)?.hash || 'GENESIS',
    };
    value.audit.push({ ...event, hash: digest(JSON.stringify(event)) });
    workspaces.set(tenant_id, value);
  }
  const failure = (res: express.Response, status: number, message: string) =>
    res.status(status).json({ error: message });
  router.get('/state', (req, res) => {
    const value = state(req);
    let previous = 'GENESIS';
    const audit_valid = value.audit.every((event) => {
      const { hash, ...payload } = event;
      const valid =
        payload.prev_hash === previous &&
        digest(JSON.stringify(payload)) === hash;
      previous = hash;
      return valid;
    });
    const drafts = value.drafts.filter((draft) => allowed(req, draft.kind));
    const ids = new Set([
      ...drafts.map((draft) => draft.id),
      ...(allowed(req, 'bank') ? value.batches.map((batch) => batch.id) : []),
    ]);
    res.json({
      drafts,
      batches: allowed(req, 'bank') ? value.batches : [],
      audit: value.audit.filter((event) => ids.has(event.object_id)),
      audit_valid,
      provider_status: 'not_configured',
      external_delivery_enabled: false,
      synthetic_only: true,
    });
  });
  function bindSource(req: express.Request, input: DraftInput): DraftInput {
    if (input.kind !== 'dispatch') return input;
    const source = state(req).drafts.find(
      (draft) =>
        draft.id === input.case_ref &&
        draft.status === 'reviewed' &&
        draft.kind !== 'dispatch',
    );
    if (!source || !allowed(req, source.kind))
      throw Error(
        'Select an accessible, independently reviewed source document.',
      );
    return {
      ...input,
      source_document: {
        id: source.id,
        version: source.version,
        content_sha256: source.content_sha256,
      },
    };
  }
  router.post('/drafts', (req, res) => {
    try {
      const input = bindSource(req, cleanDraft(req.body));
      if (!allowed(req, input.kind))
        return failure(res, 403, 'Your role cannot create this type of draft.');
      const value = state(req);
      if (value.drafts.length >= 1000)
        return failure(res, 409, 'Sample workspace draft capacity reached.');
      const at = new Date().toISOString();
      const actor = subject(req).user_id;
      const draft: OperationsDraft = {
        ...input,
        id: randomUUID(),
        version: 1,
        status: 'draft',
        created_by: actor,
        updated_by: actor,
        created_at: at,
        updated_at: at,
        content_sha256: digest(JSON.stringify(input)),
        ...(input.invoice
          ? { invoice_totals: invoiceTotals(input.invoice) }
          : {}),
      };
      value.drafts.unshift(draft);
      save(req, value, 'DRAFT_CREATED', draft.id);
      return res.status(201).json(draft);
    } catch (error) {
      return failure(
        res,
        400,
        error instanceof Error ? error.message : 'Invalid draft.',
      );
    }
  });
  router.post('/drafts/:id/:action', (req, res) => {
    const value = state(req);
    const draft = value.drafts.find((item) => item.id === req.params.id);
    if (!draft || !allowed(req, draft.kind))
      return failure(res, 404, 'Draft not found.');
    if (req.body?.version !== draft.version)
      return failure(
        res,
        409,
        'Draft changed. Reload and review its latest version.',
      );
    const actor = subject(req);
    const action = req.params.action;
    if (action === 'send')
      return failure(
        res,
        draft.status === 'reviewed' ? 503 : 409,
        draft.status === 'reviewed'
          ? 'Delivery provider not configured. Nothing was sent or paid.'
          : 'Independent content review is required. Nothing was sent or paid.',
      );
    if (action === 'submit') {
      if (!['draft', 'changes_requested'].includes(draft.status))
        return failure(res, 409, 'Only draft content can be submitted.');
      if (actor.named && draft.created_by !== actor.user_id)
        return failure(res, 403, 'Only the author may submit this draft.');
      draft.status = 'pending_review';
    } else if (action === 'review') {
      if (
        !actor.named ||
        !(
          actor.role === 'insurer_admin' ||
          reviewers[draft.kind].includes(actor.role)
        )
      )
        return failure(res, 403, 'A named, authorised reviewer must sign in.');
      if (
        draft.created_by === actor.user_id ||
        draft.updated_by === actor.user_id
      )
        return failure(
          res,
          403,
          'A different person must review this content.',
        );
      if (draft.status !== 'pending_review')
        return failure(res, 409, 'This draft is not awaiting review.');
      if (
        !['approve_content', 'request_changes'].includes(req.body.decision) ||
        typeof req.body.reason !== 'string' ||
        req.body.reason.trim().length < 8 ||
        req.body.reason.length > 1000
      )
        return failure(
          res,
          400,
          'Choose a content-review decision and provide an 8–1000 character reason.',
        );
      draft.status =
        req.body.decision === 'approve_content'
          ? 'reviewed'
          : 'changes_requested';
      draft.review = {
        actor: actor.user_id,
        reason: req.body.reason.trim(),
        at: new Date().toISOString(),
        content_sha256: draft.content_sha256,
      };
    } else if (action === 'revise') {
      if (!['draft', 'changes_requested'].includes(draft.status))
        return failure(
          res,
          409,
          'Pending or reviewed content is locked. Create a new draft revision instead.',
        );
      if (actor.named && draft.created_by !== actor.user_id)
        return failure(res, 403, 'Only the author may revise this draft.');
      try {
        const input = bindSource(req, cleanDraft(req.body));
        if (input.kind !== draft.kind)
          return failure(res, 400, 'Draft kind cannot change.');
        Object.assign(draft, input, {
          content_sha256: digest(JSON.stringify(input)),
          status: 'draft',
          review: undefined,
          ...(input.invoice
            ? { invoice_totals: invoiceTotals(input.invoice) }
            : {}),
        });
      } catch (error) {
        return failure(
          res,
          400,
          error instanceof Error ? error.message : 'Invalid revision.',
        );
      }
    } else return failure(res, 404, 'Unknown action.');
    draft.version++;
    draft.updated_by = actor.user_id;
    draft.updated_at = new Date().toISOString();
    save(req, value, `DRAFT_${action.toUpperCase()}`, draft.id, draft.version);
    return res.json(draft);
  });
  router.post('/bank-imports', (req, res) => {
    if (!allowed(req, 'bank'))
      return failure(res, 403, 'Finance access required.');
    try {
      const { label, statement_csv, expected_csv } = req.body || {};
      if (
        typeof label !== 'string' ||
        label.trim().length < 3 ||
        label.length > 120
      )
        throw Error('Provide an import label of 3–120 characters.');
      const statement = parseBankCsv(statement_csv);
      const expected = parseBankCsv(expected_csv);
      const value = state(req);
      const hash = digest(statement_csv);
      if (value.batches.some((batch) => batch.statement_sha256 === hash))
        return failure(
          res,
          409,
          'This exact statement has already been imported. No duplicate batch was created.',
        );
      // Reusing source line identities across batches could double count a receipt.
      const previous = new Set(
        value.batches.flatMap((batch) =>
          batch.statement.map((line) => line.line_id),
        ),
      );
      if (statement.some((line) => previous.has(line.line_id)))
        return failure(
          res,
          409,
          'A statement line ID was already imported. Review the existing batch.',
        );
      if (value.batches.length >= 100)
        return failure(res, 409, 'Sample bank-import capacity reached.');
      const previouslyProposed = new Set(
        value.batches.flatMap((batch) =>
          batch.proposals
            .filter((row) => row.status === 'proposed')
            .map((row) => row.expected_id),
        ),
      );
      const proposals = proposeBankMatches(statement, expected).map((row) =>
        row.expected_id && previouslyProposed.has(row.expected_id)
          ? { ...row, expected_id: null, status: 'ambiguous' as const }
          : row,
      );
      const batch: BankBatch = {
        id: randomUUID(),
        label: label.trim(),
        imported_by: subject(req).user_id,
        imported_at: new Date().toISOString(),
        statement_sha256: hash,
        expected_sha256: digest(expected_csv),
        statement,
        expected,
        proposals,
        status: 'proposals_only',
        ledger_updated: false,
      };
      value.batches.unshift(batch);
      save(req, value, 'BANK_MATCH_PROPOSALS_CREATED', batch.id);
      return res.status(201).json(batch);
    } catch (error) {
      return failure(
        res,
        400,
        error instanceof Error ? error.message : 'Invalid CSV.',
      );
    }
  });
  return router;
}
