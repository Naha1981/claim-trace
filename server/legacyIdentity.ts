import type express from 'express';
import { authUserOf } from './auth';
import type { RoleId } from '../src/lib/engine/types';

const roles: Record<string, RoleId> = {
  insurer_admin: 'head_of_forensics', investigator: 'underwriter', senior_investigator: 'underwriter',
  head_of_recoveries: 'legal_recoveries', legal: 'legal_recoveries', finance: 'finance_cfo',
  compliance: 'compliance_dpo', executive: 'compliance_dpo', assessor: 'underwriter', claims_manager: 'underwriter',
};

/** Legacy screens use a smaller role vocabulary. Never infer it from a header for a bearer user. */
export const legacyIdentity: express.RequestHandler = (req, res, next) => {
  const user = authUserOf(req)?.user;
  if (!user || req.path === '/health') return next();
  const role = roles[user.role];
  if (!role) return res.status(403).json({ error: 'This role uses the own-claim APIs, not the full insurer workspace.' });
  const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (mutation) {
    const shared = /^\/(audit\/(view|export-pdf)|demo-view-audit|compliance\/agent-analytics-export)(\/|$)/.test(req.path);
    const permitted = shared || user.role !== 'executive' && (
      /^\/kpi\/notes/.test(req.path) && role !== 'underwriter' ||
      /^\/ledger\//.test(req.path) && ['head_of_forensics', 'finance_cfo'].includes(role) ||
      /^\/vault\/(evidence|ingest|restore)$/.test(req.path) && ['head_of_forensics', 'legal_recoveries'].includes(role) ||
      req.path === '/vault/verify' && role !== 'underwriter' ||
      /^\/(decisions|recovery\/cases)$/.test(req.path) && ['head_of_forensics', 'legal_recoveries'].includes(role) ||
      /^\/anomaly\//.test(req.path) && ['head_of_forensics', 'compliance_dpo'].includes(role) ||
      /^\/claims\//.test(req.path) && ['head_of_forensics', 'legal_recoveries', 'underwriter'].includes(role) ||
      /^\/ai\//.test(req.path) && role !== 'finance_cfo'
    );
    if (!permitted) return res.status(403).json({ error: 'Your authenticated role cannot perform this workspace operation.' });
  }
  (req as any).namedReviewer = { id: user.user_id, role };
  req.headers['x-nahashield-role'] = role;
  req.headers['x-nahashield-user-id'] = user.user_id;
  next();
};
