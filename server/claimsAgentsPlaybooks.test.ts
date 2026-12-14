// The claims-agents package file and the one mapping table. SYNTHETIC DATA, no real people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadClaimsPackage, PACKAGE_FILE, PACKAGE_SHA256, PLAYBOOK_MAP, playbookFor, playbookForTeamMember } from './claimsAgentsPlaybooks';
import { buildPlaybookPrompt } from './claimsAgentsBridge';
import { AGENTS } from './agentsApi';

const VENDOR = path.dirname(PACKAGE_FILE);
const sha = (p: string) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

test('the claims-agents files are byte-for-byte the upstream copies: package, Apache-2.0 LICENSE, NOTICE and LICENSING.md', () => {
  const upstream = JSON.parse(fs.readFileSync(path.join(VENDOR, 'UPSTREAM.json'), 'utf8')) as { commit: string; source_sha256: Record<string, string> };
  assert.match(upstream.commit, /^caff40b/);
  assert.deepEqual(Object.keys(upstream.source_sha256).sort(), ['LICENSE', 'LICENSING.md', 'NOTICE', 'claims-package.json']);
  for (const [file, hash] of Object.entries(upstream.source_sha256)) assert.equal(sha(path.join(VENDOR, file)), hash, `${file} differs from the upstream copy`);
  assert.equal(upstream.source_sha256['claims-package.json'], PACKAGE_SHA256);
  assert.match(fs.readFileSync(path.join(VENDOR, 'LICENSE'), 'utf8'), /Apache License\s+Version 2\.0, January 2004/);
});

test('the package holds the 11 playbooks, every one on "ask", and each is mapped to exactly one existing agent and room specialist', () => {
  const loaded = loadClaimsPackage();
  assert.ok(loaded.ok, 'package loads');
  if (!loaded.ok) return;
  assert.equal(loaded.pkg.id, 'naha-claims-integrity');
  assert.equal(loaded.pkg.playbooks.size, 11);
  assert.equal(PLAYBOOK_MAP.length, 11);
  assert.deepEqual(PLAYBOOK_MAP.map((m) => m.playbook).sort(), [...loaded.pkg.playbooks.keys()].sort(), 'every playbook in the file is mapped, and only those');
  const team = JSON.parse(fs.readFileSync(path.resolve('server/insuranceTeam.json'), 'utf8')) as { id: string; name: string }[];
  for (const m of PLAYBOOK_MAP) {
    assert.ok(AGENTS.some((a) => a.agent_id === m.agent_id), `${m.agent_id} is an existing agent`);
    assert.equal(team.find((t) => t.id === m.team_id)?.name, loaded.pkg.playbooks.get(m.playbook)!.name, `${m.playbook} is the room specialist of the same name`);
    assert.equal(playbookForTeamMember(m.team_id)?.playbook, m.playbook);
    assert.equal(playbookFor(m.agent_id, m.playbook)?.playbook, m.playbook);
  }
  for (const a of AGENTS) assert.ok(PLAYBOOK_MAP.filter((m) => m.agent_id === a.agent_id && m.default_for_agent).length <= 1, `${a.agent_id} has at most one default playbook`);
  assert.equal(playbookFor('tool_integration_auditor')?.playbook, 'tool-integration-auditor');
  assert.equal(playbookFor('tool_integration_auditor', 'devsecops-privacy-assurance')?.playbook, 'devsecops-privacy-assurance');
  assert.equal(playbookFor('investigator_lead', 'devsecops-privacy-assurance'), null, 'a playbook is only reachable through its own agent');
  assert.equal(playbookFor('ombud_complaints'), null);
});

test('a changed or missing package file runs no playbook', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-ca-pkg-'));
  try {
    const copy = path.join(dir, 'claims-package.json');
    const bytes = fs.readFileSync(PACKAGE_FILE);
    fs.writeFileSync(copy, Buffer.concat([bytes, Buffer.from(' ')]));
    assert.deepEqual(loadClaimsPackage(copy), { ok: false, code: 'PACKAGE_INTEGRITY_FAILED' });
    assert.deepEqual(loadClaimsPackage(path.join(dir, 'absent.json')), { ok: false, code: 'PACKAGE_MISSING' });
    fs.writeFileSync(copy, bytes);
    assert.equal(loadClaimsPackage(copy).ok, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the prompt is built from the file: this playbook\'s instructions and procedure, the team brief, and no other playbook', () => {
  const loaded = loadClaimsPackage();
  if (!loaded.ok) throw Error('package');
  const raw = JSON.parse(fs.readFileSync(PACKAGE_FILE, 'utf8')).package;
  const doc = raw.agents.find((a: { key: string }) => a.key === 'document-evidence-analyst');
  const skill = raw.skills.entries.find((s: { name: string }) => s.name === 'document-evidence-analyst');
  const other = raw.agents.find((a: { key: string }) => a.key === 'estate-benefit-authority-analyst');
  const prompt = buildPlaybookPrompt(loaded.pkg, loaded.pkg.playbooks.get('document-evidence-analyst')!, { case_text: 'Claim SYN-CLM-001.', rules_findings: [], message: 'What is missing?' });
  assert.ok(prompt.includes(doc.soul), 'standing instructions, unchanged');
  assert.ok(prompt.includes(skill.instructions), 'specialist procedure, unchanged');
  assert.ok(prompt.includes(raw.team.brief), 'team brief, unchanged');
  assert.equal(prompt.includes(other.soul), false);
  assert.ok(prompt.includes(PACKAGE_SHA256));
});
