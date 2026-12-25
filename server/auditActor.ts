// The signed-in account behind the current request, for audit rows (21 Dec 2026 acceptance test, fix 2).
//
// The workspace works on five "desks" (head_of_forensics, finance_cfo, ...). Each of the 14 account
// roles maps onto the nearest desk for what the screens let it do (server.ts getActorContext). Audit
// rows were written with the desk, so a claims manager's decision read "head_of_forensics" and an
// insurer admin's page view read "finance_cfo". An audit row must name the real account and role.
//
// This module only records WHO; it never widens or narrows what anyone may do. Store.logAudit asks it:
// when the row is written for the signed-in account itself, the row carries that account's real role and
// keeps the desk in details.desk. Rows for anyone else (system jobs, sample desks) are unchanged.
import { auditMetadata, auditReference } from './auditPrivacy';
import { AsyncLocalStorage } from 'node:async_hooks';
import type express from 'express';
import { authUserOf } from './auth';

export interface AuditActor { user_id: string; role: string; tenant_id?: string; email?: string }
const current = new AsyncLocalStorage<AuditActor>();

export function auditActorNow(): AuditActor | undefined { return current.getStore(); }
export function runAsAuditActor<T>(actor: AuditActor, fn: () => T): T { return current.run(actor, fn); }

/** Express middleware: requests signed in with an account token carry that account for audit rows. */
export function auditActorMiddleware(): express.RequestHandler {
  return (req, _res, next) => {
    const au = authUserOf(req);
    if (au?.via === 'token' && au.user?.user_id && au.user.role) return current.run({ user_id: String(au.user.user_id), role: String(au.user.role), tenant_id: au.user.tenant_id ? String(au.user.tenant_id) : undefined, email: au.user.email ? String(au.user.email) : undefined }, next);
    next();
  };
}

/** The role and details an audit row should carry. Same object back when nothing changes. */
export function trueAuditRole<E extends { actor_role: string; actor_id: string; details?: Record<string, unknown> }>(entry: E): E {
  const who = current.getStore();
  const self = who && (entry.actor_id === who.user_id || entry.actor_id === who.email);
  if (self && entry.actor_role === who.role && entry.actor_id === who.user_id && !entry.details) return entry;
  return { ...entry, actor_id: self ? who.user_id : auditReference(entry.actor_id), actor_role: self ? who.role : entry.actor_role, ...(entry.details || (self && entry.actor_role !== who.role) ? { details: auditMetadata({ ...(entry.details ?? {}), ...(self && entry.actor_role !== who.role ? { desk: entry.actor_role } : {}) }) as Record<string, unknown> } : {}) };
}
