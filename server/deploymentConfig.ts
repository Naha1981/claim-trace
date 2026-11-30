import path from 'node:path';
import { loadSeedUsers } from './auth';

export type DeploymentMode = 'evaluation' | 'staging' | 'production';
const roles = new Set(['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support']);

/** Configuration checks only: never a claim of functional/legal acceptance. */
export function deploymentProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const mode = env.NAHASHIELD_DEPLOYMENT || 'evaluation';
  if (!['evaluation', 'staging', 'production'].includes(mode)) return ['Unknown NAHASHIELD_DEPLOYMENT; refusing an implicit evaluation fallback.'];
  if (mode === 'evaluation') return [];
  const problems: string[] = [];
  if (env.NODE_ENV !== 'production') problems.push('Protected deployments must use NODE_ENV=production.');
  if (env.NAHASHIELD_LOGIN !== 'on') problems.push('Protected deployments require NAHASHIELD_LOGIN=on.');
  if (!/^[a-f0-9]{64}$/i.test(env.NAHASHIELD_AUTH_SECRET || '')) problems.push('Set a stable random 32-byte hex NAHASHIELD_AUTH_SECRET in the host secret manager.');
  if (env.NAHASHIELD_ACCESS_CODE) problems.push('Bootstrap access-code bypass must be disabled on protected deployments.');
  if (!env.NAHASHIELD_DATA_DIR || !path.isAbsolute(env.NAHASHIELD_DATA_DIR)) problems.push('Set NAHASHIELD_DATA_DIR to a private absolute persistent-volume path.');
  if (!['af-south-1', 'southafricanorth', 'southafricawest'].includes(env.NAHASHIELD_REGION || '')) problems.push('Select an approved South African region; a label alone is not proof of residency.');
  try {
    const url = new URL(env.APP_URL || '');
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !url.hostname.includes('.') || /(^|\.)(localhost|invalid|test|example)$/.test(url.hostname) || /(^|\.)example\.(com|net|org)$/.test(url.hostname) || /replace/i.test(url.hostname) || ['127.0.0.1', '0.0.0.0'].includes(url.hostname)) throw Error();
    if (url.hostname === 'claimtrace.nahalabs.co.za') problems.push('The dedicated deployment must not replace the existing public evaluation hostname.');
  } catch { problems.push('APP_URL must be a dedicated HTTPS origin, without credentials, a path or query.'); }
  try {
    const database = new URL(env.DATABASE_URL || '');
    if (!['postgres:', 'postgresql:'].includes(database.protocol) || !database.hostname || [...database.searchParams.keys()].some(key => key.toLowerCase().startsWith('ssl'))) throw Error();
  } catch { problems.push('Configure a dedicated PostgreSQL DATABASE_URL without SSL URL overrides; protected deployments enforce certificate verification.'); }
  const users = loadSeedUsers(env);
  let raw: unknown;
  try { raw = JSON.parse(env.NAHASHIELD_USERS_JSON || ''); } catch { /* Report without echoing secrets. */ }
  if (!Array.isArray(raw) || !raw.length || raw.length !== users.length) problems.push('Provision a complete nonempty NAHASHIELD_USERS_JSON account roster.');
  const ids = new Set<string>(), emails = new Set<string>();
  for (const user of users) {
    if (typeof user.email !== 'string' || typeof user.user_id !== 'string' || typeof user.tenant_id !== 'string') {
      problems.push('Every account needs string identity, tenant and email fields.'); continue;
    }
    const email = user.email.toLowerCase().trim();
    if (typeof user.user_id !== 'string' || typeof user.tenant_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{1,127}$/.test(user.user_id) || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{1,127}$/.test(user.tenant_id) || !roles.has(user.role) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('Every account needs a valid identity, role, email and explicitly provisioned tenant.');
    if (ids.has(user.user_id) || emails.has(email)) problems.push('Account IDs and email addresses must be unique.');
    ids.add(user.user_id); emails.add(email);
    if (user.password || !/^scrypt:16384:[a-f0-9]{32}:[a-f0-9]{64}$/i.test(user.password_hash || '')) problems.push('Protected accounts require supported scrypt password hashes, not plaintext passwords.');
  }
  if (!users.some(user => user.role === 'insurer_admin')) problems.push('Provision a named insurer administrator before activating a protected host.');
  return [...new Set(problems)];
}

export function assertDeploymentConfig(env: NodeJS.ProcessEnv = process.env): DeploymentMode {
  const problems = deploymentProblems(env);
  if (problems.length) throw new Error('Deployment configuration refused:\n- ' + problems.join('\n- '));
  return (env.NAHASHIELD_DEPLOYMENT || 'evaluation') as DeploymentMode;
}


export function protectedDeployment(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NAHASHIELD_DEPLOYMENT === 'staging' || env.NAHASHIELD_DEPLOYMENT === 'production';
}
