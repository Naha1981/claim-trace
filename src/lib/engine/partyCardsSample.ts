// FICTIONAL sample book for party cards (Fraud Network Investigation, Phase 1).
// Every name, number and address below is invented. ID numbers deliberately
// fail their check digit, so none is a real person's ID.
//
// What it exercises:
// * One phone typed three ways (FNP-001..003) -> one phone party. All three
//   claims are in household HH-A: a family sharing a phone, the innocent case.
// * One bank account typed two ways on two unrelated households (FNP-004, FNP-005)
//   -> one bank party, shown as a count with no household explanation.
// * One funeral parlour and one doctor each spelled two ways -> one party each.
// * Two beneficiaries with the same name and no ID (FNP-001, FNP-004) -> two
//   people: a name alone never joins people.
// * One address written two ways (FNP-002, FNP-003) -> one address party.

export const PARTY_SAMPLE_HEADERS = [
  'Claim No', 'Policy Number', 'Insured ID', 'Insured Name', 'Claimant ID', 'Claimant Name', 'Beneficiary', 'Bank Account', 'Account Holder',
  'Cell', 'Email', 'Address', 'Funeral Parlour', 'Doctor', 'Agent', 'Household', 'Amount', 'Date of Death', 'Date Reported', 'Product',
] as const;

/** 13-digit sample IDs that fail the SA check digit (tests assert this). */
export const SAMPLE_IDS = {
  insured1: '5001015800081', insured2: '4802026900082', insured3: '5203035800083', insured4: '4504046900084', insured5: '6105055800085',
  claimantA: '7806065800086', claimantB: '8107076900087', claimantC: '7608085800088',
} as const;

export const SAMPLE_PHONE_TYPINGS = ['082 555 0101', '+27 (82) 555-0101', '0027825550101'] as const;
export const SAMPLE_BANK_TYPINGS = ['6200 0111 1122', '620001111122'] as const;

const rows: string[][] = [
  ['FNP-001', 'POL-501', SAMPLE_IDS.insured1, 'Sample Mother Zulu', SAMPLE_IDS.claimantA, 'Sample Thandi Zulu', 'Sample Lerato Nkosi', '4100 2222 333', 'Sample Thandi Zulu',
    SAMPLE_PHONE_TYPINGS[0], 'thandi.sample@example.test', '14 Acacia St, Sampleville, 1804', 'Siyakhula Funerals (Pty) Ltd', 'Dr. N. Pillay', 'AG-07', 'HH-A', '15000', '2026-09-01', '2026-09-04', 'Funeral'],
  ['FNP-002', 'POL-502', SAMPLE_IDS.insured2, 'Sample Father Zulu', SAMPLE_IDS.claimantA, 'Sample Thandi Zulu', 'Sample Thandi Zulu', '4100 2222 333', 'Sample Thandi Zulu',
    SAMPLE_PHONE_TYPINGS[1], 'Thandi.Sample@Example.test', '9 Baobab Road, Sampleville, 1804', 'SIYAKHULA FUNERAL PARLOUR', 'N Pillay', 'AG-07', 'HH-A', '15000', '2026-09-20', '2026-09-22', 'Funeral'],
  ['FNP-003', 'POL-503', SAMPLE_IDS.insured3, 'Sample Gogo Zulu', SAMPLE_IDS.claimantB, 'Sample Sipho Zulu', 'Sample Sipho Zulu', '4100 9999 001', 'Sample Sipho Zulu',
    SAMPLE_PHONE_TYPINGS[2], '', '9 baobab rd sampleville 1804 South Africa', 'Siyakhula Funerals', 'Dr N Pillay', 'AG-07', 'HH-A', '10000', '2026-10-02', '2026-10-03', 'Funeral'],
  ['FNP-004', 'POL-610', SAMPLE_IDS.insured4, 'Sample Uncle Dube', SAMPLE_IDS.claimantC, 'Sample Musa Dube', 'Sample Lerato Nkosi', SAMPLE_BANK_TYPINGS[0], 'Sample K Mahlangu',
    '071 555 0202', '', '3 Kiaat Ave, Testdorp, 0157', 'Lesedi Funeral Home', 'Dr. P. Naidoo', 'AG-19', 'HH-B', '20000', '2026-10-05', '2026-10-06', 'Funeral'],
  ['FNP-005', 'POL-733', SAMPLE_IDS.insured5, 'Sample Aunt Khumalo', '', 'Sample Zanele Khumalo', 'Sample Zanele Khumalo', SAMPLE_BANK_TYPINGS[1], 'Sample K Mahlangu',
    '060 555 0303', '', '77 Marula Cres, Fictiontown, 2090', 'Lesedi Funeral Home', 'Dr. P. Naidoo', 'AG-19', 'HH-C', '20000', '2026-10-09', '2026-10-10', 'Funeral'],
];

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The sample book as CSV, ready for the claims-file upload. */
export function partyCardsSampleCsv(): string {
  return [PARTY_SAMPLE_HEADERS.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n');
}
