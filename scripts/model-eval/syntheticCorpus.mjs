// Invented claim notes for retrieval evaluation. Fictional events, no people, no ID numbers,
// no insurer data. Each query is a paraphrase of exactly one note; two notes share each topic so
// the right answer has a close neighbour to beat.
export const NOTES = [
  ['N01', 'Hail cracked the windscreen and dented the bonnet while the car stood in an open parking lot.'],
  ['N02', 'A stone thrown up by a truck on the highway left a chip in the windscreen.'],
  ['N03', 'The geyser burst overnight and water came through the ceiling onto the lounge carpet.'],
  ['N04', 'A leaking pipe under the kitchen sink warped the cupboard doors over several weeks.'],
  ['N05', 'Laptop and phone were taken from the car after the side window was smashed at a fuel station.'],
  ['N06', 'Burglars forced the back door of the house and took the television and a jewellery box.'],
  ['N07', 'The insured car was hit from behind while waiting at a traffic light; the other driver accepted fault.'],
  ['N08', 'While reversing out of a parking bay the vehicle scraped a pillar and damaged the rear bumper.'],
  ['N09', 'An electrical fault in the garage started a fire that destroyed the tumble dryer and tools.'],
  ['N10', 'A pot left on the stove caught fire and smoke damaged the kitchen walls and ceiling.'],
  ['N11', 'Heavy rain flooded the basement and ruined boxes of stored documents and a freezer.'],
  ['N12', 'Storm winds lifted roof sheets and rain entered the main bedroom.'],
  ['N13', 'The claimant slipped on a wet shop floor and fractured a wrist; the shop had no warning sign.'],
  ['N14', 'A visitor tripped over a loose paving stone at the insured property and injured an ankle.'],
  ['N15', 'The vehicle was taken at gunpoint from the driveway in the evening and has not been recovered.'],
  ['N16', 'The car was stolen from a shopping centre parking garage while the owner was inside.'],
];

export const QUERIES = [
  ['ice storm damaged the glass and hood of the parked vehicle', 'N01'],
  ['gravel from a lorry chipped the front glass on the freeway', 'N02'],
  ['hot water cylinder exploded and soaked the living room through the roof', 'N03'],
  ['slow plumbing leak beneath the sink damaged kitchen cabinets', 'N04'],
  ['electronics stolen from vehicle after break-in at a petrol station', 'N05'],
  ['house break-in through the rear door, TV and jewellery stolen', 'N06'],
  ['rear-end collision at a robot, third party admitted liability', 'N07'],
  ['bumped a column while backing out, back bumper damaged', 'N08'],
  ['wiring short circuit caused a blaze in the garage', 'N09'],
  ['cooking fire on the hob left soot on kitchen walls', 'N10'],
  ['downpour flooded the cellar, documents and freezer destroyed', 'N11'],
  ['wind blew off part of the roof and rain got into the bedroom', 'N12'],
  ['customer fell on a slippery supermarket floor and broke a wrist', 'N13'],
  ['guest twisted an ankle on uneven paving at the property', 'N14'],
  ['armed hijacking at home, car not found', 'N15'],
  ['vehicle stolen from a mall parking garage', 'N16'],
];

/** Plain keyword overlap, the baseline any model has to beat to be worth its memory. */
export function keywordRank(query, notes) {
  const words = (s) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  const q = words(query);
  return notes
    .map(([id, text]) => { const t = words(text); let n = 0; for (const w of q) if (t.has(w)) n++; return { id, score: n / Math.sqrt(t.size * q.size || 1) }; })
    .sort((a, b) => b.score - a.score)
    .map((r) => r.id);
}
