import 'dotenv/config';
import { deploymentProblems } from '../server/deploymentConfig';

const problems = deploymentProblems();
const expected = process.argv[2];
if (expected && (!['staging', 'production'].includes(expected) || process.env.NAHASHIELD_DEPLOYMENT !== expected)) problems.push('Service instance must exactly match its protected deployment mode.');
if (problems.length) {
  console.error('Deployment refused. Configuration values/secrets are not printed.');
  for (const problem of problems) console.error('- ' + problem);
  process.exitCode = 1;
} else {
  console.log(`Configuration checks passed for ${process.env.NAHASHIELD_DEPLOYMENT || 'evaluation'}. This does not grant live-claims, legal or commercial acceptance.`);
}
