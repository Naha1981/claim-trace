import { leadsCsv } from '../../../src/lib/lookbackReport';
const lead: any = { rule: 'd', pattern: '=HYPERLINK("http://example.invalid","x")', strength: 'moderate', measure: { observed: '=1+1' }, innocent: 'i', next_check: 'n', hold: false, match_confidence: 1, match_basis: 'b', claim_refs: ['=2+2', 'CLM-1'], matched: [] };
console.log(leadsCsv({ network: { leads: [lead] } as any, synthetic: false }).split('\n')[1]);
