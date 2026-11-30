import test from 'node:test'; import assert from 'node:assert/strict';
import * as C from './caseRules';
const base = { issuedAt: '2026-10-01T10:00:00Z', deathAt: '2026-10-03T10:00:00Z', coverIncreasedAt: '2026-09-20T10:00:00Z', policiesOnLife: 2, payerFundsUnrelatedLives: 3, beneficiaryImmediateFamily: false, proposerIsThirdParty: true, consentOnFile: false, waitingPeriodDays: 6, insurableInterestShown: false, independentContactChannels: 1 };
test('murder-for-hire indicators fire and clear at the boundary', () => {
  assert.ok(C.riskRules(base).every(r => r.fired));
  const ok = C.riskRules({ ...base, deathAt: '2026-10-03T10:00:01Z', coverIncreasedAt: null, policiesOnLife: 1, payerFundsUnrelatedLives: 2, beneficiaryImmediateFamily: true, proposerIsThirdParty: false, consentOnFile: true, waitingPeriodDays: 2, insurableInterestShown: true, independentContactChannels: 2 });
  assert.ok(ok.every(r => !r.fired));
});
test('death corroboration', () => {
  assert.ok(C.deathChecks({ registryConfirmed: false, policeReportOnFile: false, telecomActiveAfterDeath: true, bankActiveAfterDeath: true, policyActivityAfterDeath: true, sameCertificateHashOnOtherClaim: true }).every(r => r.fired));
  assert.ok(C.deathChecks({ registryConfirmed: true, policeReportOnFile: true, telecomActiveAfterDeath: false, bankActiveAfterDeath: false, policyActivityAfterDeath: false, sameCertificateHashOnOtherClaim: false }).every(r => !r.fired));
});
test('recovery desk: payment, close, write-off', () => {
  const r0: C.Rec = { id: 'R1', claim: 'CLM-1', owed: 1000, paid: 0, state: 'open', log: [] };
  const r1 = C.recordPayment(r0, 400, 'BNK-1'); assert.equal(r1.state, 'part_paid');
  assert.throws(() => C.closeRec(r1), /NOT_RECOVERED/); assert.throws(() => C.recordPayment(r1, 700, 'x'), /TOO_MUCH/); assert.throws(() => C.recordPayment(r1, 100, ' '), /BANK_REF/);
  const r2 = C.recordPayment(r1, 600, 'BNK-2'); assert.equal(r2.state, 'recovered'); assert.equal(C.closeRec(r2).state, 'closed');
  assert.throws(() => C.recordPayment(C.closeRec(r2), 1, 'b'), /CLOSED/);
  const w = C.writeOff(r1, 'Debtor untraceable', 'Sipho'); assert.equal(w.state, 'written_off'); assert.match(w.log.at(-1)!, /R600 not recovered/);
  assert.throws(() => C.writeOff(r0, '', 'S'), /REASON/);
});
test('property existence: radius, imagery age, vacant land, rural safeguard', () => {
  const f = (o: Partial<C.PropFacts>) => C.propertyChecks({ buildingFound: true, footprintDistanceM: 50, imageryAgeMonths: 24, landUse: 'residential', ...o }).map(r => r.fired);
  assert.deepEqual(f({}), [false, false, false, false]);
  assert.deepEqual(f({ footprintDistanceM: 51, imageryAgeMonths: 25, landUse: 'vacant' }), [false, true, true, true]);
  assert.deepEqual(f({ buildingFound: false }), [true, false, false, false]);
  assert.deepEqual(f({ buildingFound: false, landUse: 'farm', footprintDistanceM: 900 }), [false, false, false, false]);
});
test('staged incident indicators: boundaries, data gaps, named decider', () => {
  const base: C.StagedFacts = { postMortemDeathAt: '2026-10-03T02:00', claimedAccidentAt: '2026-10-03T08:00', bodyFoundKmFromPhone: 5, injuryPatternMatchesDamage: true, coverStartedOrRaisedDaysBeforeDeath: 31, policiesOnLife: 1, claimsSharingBeneficiaryAddressOrPayer: 0 };
  assert.deepEqual(C.stagedIncidentChecks(base).map(r => r.fired), [false, false, false, false, false, false]);
  assert.deepEqual(C.stagedIncidentChecks({ ...base, claimedAccidentAt: '2026-10-03T08:01', bodyFoundKmFromPhone: 6, injuryPatternMatchesDamage: false, coverStartedOrRaisedDaysBeforeDeath: 30, policiesOnLife: 2, claimsSharingBeneficiaryAddressOrPayer: 1 }).map(r => r.fired), [true, true, true, true, true, true]);
  const gaps = C.stagedIncidentChecks({ ...base, postMortemDeathAt: null, bodyFoundKmFromPhone: null, injuryPatternMatchesDamage: null, coverStartedOrRaisedDaysBeforeDeath: null });
  assert.deepEqual(gaps.map(r => r.gap), [true, true, true, true, false, false]); assert.ok(gaps.slice(0, 4).every(r => !r.fired && /Data gap/.test(r.detail)));
  assert.ok(gaps.every(r => /named/.test(r.decider)));
});
