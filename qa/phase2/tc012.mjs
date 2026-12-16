// TC-012: two permitted users change the same claim's owner at the same moment.
import fs from 'node:fs'; import path from 'node:path';
import { call, loadState, HERE } from './lib.mjs';
const S = loadState(); const A = S.tenants.alpha;
const cid = Object.values(A.ids.v1)[5];
const before = (await call('GET', `/api/v1/claims/${cid}`, { token: A.users.claims_manager.token })).json;
const [p1, p2] = await Promise.all([
  call('PATCH', `/api/v1/claims/${cid}`, { token: A.users.claims_manager.token, body: { owner_id: 'usr_owner_from_manager' } }),
  call('PATCH', `/api/v1/claims/${cid}`, { token: A.users.investigator.token, body: { owner_id: 'usr_owner_from_investigator' } }),
]);
const fin = (await call('GET', `/api/v1/claims/${cid}`, { token: A.users.claims_manager.token })).json;
const aud = (await call('GET', `/api/v1/claims/${cid}/audit`, { token: A.users.claims_manager.token })).json;
const upd = (aud?.items ?? aud?.events ?? []).filter((e) => e.action === 'claim.updated').slice(-2);
const hasValues = upd.some((e) => JSON.stringify(e.details ?? {}).includes('usr_owner_from'));
const versioned = false; // code review: workspaceApi.ts:820-836 has no If-Match/version check
const o = { id: 'TC-012', title: 'Concurrent conflicting owner change on one claim (PATCH owner_id)', expected: 'explicit conflict or optimistic locking; no silent lost update',
  observed: `PATCH manager ${p1.status}, PATCH investigator ${p2.status}; final owner ${fin?.owner_id}; version/ETag on claim: ${Boolean(versioned)}; audit events ${upd.length}, old/new values recorded: ${hasValues}`,
  verdict: p1.status === 200 && p2.status === 200 && !versioned ? 'FAIL' : 'PASS' };
console.log(o.verdict, o.observed);
fs.writeFileSync(path.join(HERE, 'evidence', 'tc012.json'), JSON.stringify(o, null, 1));
