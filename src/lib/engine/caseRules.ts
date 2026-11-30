// Death corroboration (T15), murder-for-hire indicators (T16), consent and insurable interest (T17), recovery desk (T25).
// Fictional inputs. Every result is a lead for a person. Unknown is not fraud.
export interface Rule { id: string; rule: string; fired: boolean; detail: string; innocent: string }
const hrs = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 3600000;
export interface DeathFacts { registryConfirmed: boolean; policeReportOnFile: boolean; telecomActiveAfterDeath: boolean; bankActiveAfterDeath: boolean; policyActivityAfterDeath: boolean; sameCertificateHashOnOtherClaim: boolean }
export function deathChecks(f: DeathFacts): Rule[] {
  return [
    { id: 'D1', rule: 'Home Affairs registry not confirmed', fired: !f.registryConfirmed, detail: f.registryConfirmed ? 'Confirmed' : 'No confirmation yet', innocent: 'The registry record can lag by days.' },
    { id: 'D2', rule: 'No police report on file for an unnatural death', fired: !f.policeReportOnFile, detail: f.policeReportOnFile ? 'On file' : 'Missing', innocent: 'The family may still be waiting for the report number.' },
    { id: 'D3', rule: 'Phone activity after the date of death', fired: f.telecomActiveAfterDeath, detail: f.telecomActiveAfterDeath ? 'Calls or data after death' : 'None', innocent: 'A relative may keep using the phone.' },
    { id: 'D4', rule: 'Bank activity after the date of death', fired: f.bankActiveAfterDeath, detail: f.bankActiveAfterDeath ? 'Card or debit activity' : 'None', innocent: 'Debit orders keep running until the bank is told.' },
    { id: 'D5', rule: 'Policy activity after the date of death', fired: f.policyActivityAfterDeath, detail: f.policyActivityAfterDeath ? 'Change requested after death' : 'None', innocent: 'A family member may be tidying up the policy.' },
    { id: 'D6', rule: 'Same certificate hash on another claim', fired: f.sameCertificateHashOnOtherClaim, detail: f.sameCertificateHashOnOtherClaim ? 'Match found' : 'No match', innocent: 'A family can file the same certificate with two insurers.' },
  ];
}
export interface RiskFacts { issuedAt: string; deathAt: string; coverIncreasedAt: string | null; policiesOnLife: number; payerFundsUnrelatedLives: number; beneficiaryImmediateFamily: boolean; proposerIsThirdParty: boolean; consentOnFile: boolean; waitingPeriodDays: number; insurableInterestShown: boolean; independentContactChannels: number }
export function riskRules(f: RiskFacts): Rule[] {
  const toDeath = hrs(f.issuedAt, f.deathAt); const incr = f.coverIncreasedAt ? hrs(f.coverIncreasedAt, f.deathAt) : null;
  return [
    { id: 'R1', rule: 'Death within 48 hours of policy issue', fired: toDeath >= 0 && toDeath <= 48, detail: `${toDeath.toFixed(0)} hours after issue`, innocent: 'Accidental cover can start the same day an accident happens by chance.' },
    { id: 'R2', rule: 'Cover increased within 30 days before death', fired: incr !== null && incr >= 0 && incr <= 720, detail: incr === null ? 'No increase' : `${(incr / 24).toFixed(0)} days before death`, innocent: 'Families raise cover when a child is born or a loan is taken.' },
    { id: 'R3', rule: 'More than one policy on the deceased', fired: f.policiesOnLife > 1, detail: `${f.policiesOnLife} policies`, innocent: 'People hold cover with several insurers.' },
    { id: 'R4', rule: 'One payer funds 3 or more unrelated lives', fired: f.payerFundsUnrelatedLives >= 3, detail: `${f.payerFundsUnrelatedLives} lives`, innocent: 'A burial society or employer pays for many members.' },
    { id: 'R5', rule: 'Beneficiary is not immediate family', fired: !f.beneficiaryImmediateFamily, detail: f.beneficiaryImmediateFamily ? 'Immediate family' : 'Not immediate family', innocent: 'Extended family often bears the funeral cost.' },
    { id: 'R6', rule: 'Policy proposed by a third party', fired: f.proposerIsThirdParty, detail: f.proposerIsThirdParty ? 'Third-party proposer' : 'Self-proposed', innocent: 'A relative may help an elderly person sign up.' },
    { id: 'R7', rule: 'Insured consent missing', fired: !f.consentOnFile, detail: f.consentOnFile ? 'On file' : 'Missing', innocent: 'The consent form may be stored elsewhere.' },
    { id: 'R8', rule: 'Death during the waiting period', fired: toDeath >= 0 && toDeath / 24 < f.waitingPeriodDays, detail: `Waiting period ${f.waitingPeriodDays} days, death at day ${(toDeath / 24).toFixed(0)}`, innocent: 'Accidental death is often exempt from waiting periods.' },
    { id: 'R9', rule: 'Insurable interest not shown', fired: !f.insurableInterestShown, detail: f.insurableInterestShown ? 'Shown' : 'Not shown', innocent: 'The link may simply not be written down yet.' },
    { id: 'R10', rule: 'Fewer than 2 independent contact channels', fired: f.independentContactChannels < 2, detail: `${f.independentContactChannels} channels`, innocent: 'Some customers have only one phone.' },
  ];
}
export type RecState = 'open' | 'part_paid' | 'recovered' | 'closed' | 'written_off';
export interface Rec { id: string; claim: string; owed: number; paid: number; state: RecState; log: string[] }
export function recordPayment(r: Rec, amount: number, bankRef: string): Rec {
  if (r.state === 'closed' || r.state === 'written_off') throw new Error('CLOSED');
  if (!(amount > 0)) throw new Error('AMOUNT');
  if (!bankRef.trim()) throw new Error('BANK_REF');
  if (r.paid + amount > r.owed) throw new Error('TOO_MUCH');
  const paid = r.paid + amount;
  return { ...r, paid, state: paid === r.owed ? 'recovered' : 'part_paid', log: [...r.log, `Payment R${amount} matched to bank ref ${bankRef.trim()}`] };
}
export function closeRec(r: Rec): Rec {
  if (r.state !== 'recovered') throw new Error('NOT_RECOVERED');
  return { ...r, state: 'closed', log: [...r.log, 'Closed after full bank-matched recovery'] };
}
export function writeOff(r: Rec, reason: string, approver: string): Rec {
  if (r.state === 'closed' || r.state === 'written_off') throw new Error('CLOSED');
  if (!reason.trim() || !approver.trim()) throw new Error('REASON');
  return { ...r, state: 'written_off', log: [...r.log, `Written off by ${approver.trim()}: ${reason.trim()}. R${r.owed - r.paid} not recovered`] };
}
// Property existence (T14): leads from map evidence. Rural and informal addresses are safeguarded.
export interface PropFacts { buildingFound: boolean; footprintDistanceM: number; imageryAgeMonths: number; landUse: 'residential' | 'vacant' | 'farm' | 'informal'; }
export const FOOTPRINT_RADIUS_M = 50;
export function propertyChecks(f: PropFacts): Rule[] {
  const rural = f.landUse === 'farm' || f.landUse === 'informal';
  return [
    { id: 'P1', rule: 'No building structure found at the address', fired: !f.buildingFound && !rural, detail: f.buildingFound ? 'Structure found' : rural ? 'None found, but rural or informal address: safeguard applies, no lead raised' : 'None found', innocent: 'New builds are often missing from the map.' },
    { id: 'P2', rule: `Nearest building footprint more than ${FOOTPRINT_RADIUS_M} m from the point`, fired: f.buildingFound && f.footprintDistanceM > FOOTPRINT_RADIUS_M && !rural, detail: `${f.footprintDistanceM} m away`, innocent: 'Geocoders place points at the street, not the house.' },
    { id: 'P3', rule: 'Imagery older than 24 months, so it cannot confirm anything', fired: f.imageryAgeMonths > 24, detail: `${f.imageryAgeMonths} months old`, innocent: 'Free imagery updates slowly. Ask for a photo or visit.' },
    { id: 'P4', rule: 'Address looks like vacant land', fired: f.landUse === 'vacant', detail: f.landUse, innocent: 'A plot may be bought before it is built on.' },
  ];
}
// Staged-incident indicators (body placed to look like a road accident). Fictional inputs. Every result is a lead for a named person to decide.
export interface StagedFacts {
  postMortemDeathAt: string | null; claimedAccidentAt: string | null; // ISO local times, null = not provided
  bodyFoundKmFromPhone: number | null; // distance between where the body was found and the last phone/SIM location, null = no telco data
  injuryPatternMatchesDamage: boolean | null; // injury pattern vs vehicle damage report, null = no report
  coverStartedOrRaisedDaysBeforeDeath: number | null;
  policiesOnLife: number;
  claimsSharingBeneficiaryAddressOrPayer: number; // other claims with the same beneficiary, address or payer
}
export const STAGED_DECIDER = 'Senior claims investigator (named in the case file)';
export function stagedIncidentChecks(f: StagedFacts): (Rule & { gap: boolean; decider: string })[] {
  const gap = (id: string, rule: string, what: string) => ({ id, rule, fired: false, gap: true, detail: `Data gap: ${what}. Unknown is not a finding.`, innocent: 'The record may simply not have been requested or received yet.', decider: STAGED_DECIDER });
  const out: (Rule & { gap: boolean; decider: string })[] = [];
  if (f.postMortemDeathAt === null || f.claimedAccidentAt === null) out.push(gap('X1', 'Post-mortem time of death differs from the claimed accident time', 'post-mortem or accident time missing'));
  else { const h = Math.abs(new Date(f.claimedAccidentAt).getTime() - new Date(f.postMortemDeathAt).getTime()) / 3600000; out.push({ id: 'X1', rule: 'Post-mortem time of death differs from the claimed accident time by more than 6 hours', fired: h > 6, gap: false, detail: `${h.toFixed(1)} hours apart`, innocent: 'Estimating time of death is imprecise, and the accident time may be reported loosely.', decider: STAGED_DECIDER }); }
  if (f.bodyFoundKmFromPhone === null) out.push(gap('X2', 'Body found far from the last phone or SIM location', 'no phone or SIM location data'));
  else out.push({ id: 'X2', rule: 'Body found more than 5 km from the last phone or SIM location', fired: f.bodyFoundKmFromPhone > 5, gap: false, detail: `${f.bodyFoundKmFromPhone} km apart`, innocent: 'The phone may have been off, left behind, or have poor coverage on that road.', decider: STAGED_DECIDER });
  if (f.injuryPatternMatchesDamage === null) out.push(gap('X3', 'Injury pattern does not fit the vehicle damage report', 'no vehicle damage report'));
  else out.push({ id: 'X3', rule: 'Injury pattern does not fit the vehicle damage report', fired: !f.injuryPatternMatchesDamage, gap: false, detail: f.injuryPatternMatchesDamage ? 'Consistent' : 'Does not fit', innocent: 'Reports are written by different people and may describe different parts of the same event.', decider: STAGED_DECIDER });
  if (f.coverStartedOrRaisedDaysBeforeDeath === null) out.push(gap('X4', 'Cover started or raised shortly before death', 'policy dates missing'));
  else out.push({ id: 'X4', rule: 'Cover started or raised within 30 days before death', fired: f.coverStartedOrRaisedDaysBeforeDeath <= 30, gap: false, detail: `${f.coverStartedOrRaisedDaysBeforeDeath} days before death`, innocent: 'Families raise cover after a birth, a marriage or a loan.', decider: STAGED_DECIDER });
  out.push({ id: 'X5', rule: 'More than one policy on the same life', fired: f.policiesOnLife > 1, gap: false, detail: `${f.policiesOnLife} policies`, innocent: 'People often hold cover with several insurers.', decider: STAGED_DECIDER });
  out.push({ id: 'X6', rule: 'Same beneficiary, address or payer on other claims', fired: f.claimsSharingBeneficiaryAddressOrPayer > 0, gap: false, detail: `${f.claimsSharingBeneficiaryAddressOrPayer} other claims share one`, innocent: 'Relatives share addresses, and one person often pays for the family.', decider: STAGED_DECIDER });
  return out;
}
