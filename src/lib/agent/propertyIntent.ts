/**
 * Chat-driven property look: when someone in the AI room asks a bot to go and look at an address
 * ("go to Google Earth and confirm 12 Mabaso Street, Soweto: is there a property or open space?"),
 * the assistant proposes the property agent run. Nothing starts until a person taps Approve.
 * The run itself is server-side: the address check, the browser agent on the open map, and the
 * open building data (POST /api/v1/address-checks with look: true).
 */

export interface PropertyLookIntent {
  address: string;
  claimRef: string;
  /** The person named Google Earth or Google Maps: the reply says which open map is used instead, and why. */
  mentionsGoogle: boolean;
  summary: string;
}

const LOOK = /\b(go to|go and|go on|open|look|check|confirm|see|tell me|find out|is there|verify|inspect|use)\b/;
const MAPWORDS = /\b(google earth|google maps?|earth|satellite|aerial|street ?view|openstreetmap|osm|maps?)\b/;
const PROPERTY = /\b(property|building|house|home|structure|dwelling|shack|open space|open land|vacant|empty (plot|stand|land)|stand|erf|plot|land)\b/;
const STREET = '(street|st|road|rd|avenue|ave|drive|dr|crescent|cres|lane|ln|close|cl|way|place|pl|boulevard|blvd|highway|hwy|straat|weg|rylaan|laan)';
/** The street words above as one fixed pattern (no pattern built at run time). */
const STREET_WORD = /\b(street|st|road|rd|avenue|ave|drive|dr|crescent|cres|lane|ln|close|cl|way|place|pl|boulevard|blvd|highway|hwy|straat|weg|rylaan|laan)\b/i;
const CLAIM = /\b([A-Z]{2,6}(?:-[A-Z0-9]{1,12}){1,4})\b/g;

/** Tidies the cut-out address: trims joining words and punctuation at both ends. */
function tidy(a: string): string {
  return a
    .replace(/^[\s"'“”:,-]+|[\s"'“”:,.?!-]+$/g, '')
    .replace(/^(the\s+)?(address|property|house)\s+(at\s+|of\s+)?/i, '')
    // "Erf 1204" and "Stand 55" are the address itself; only "the stand at …" loses the word.
    .replace(/^(the\s+)?(stand|erf)\s+(at|of)\s+/i, '')
    .replace(/\s+(and|to|then)\s*$/i, '')
    .trim();
}

/** Pure: pulls the address out of a chat message, or ''. */
export function extractAddress(text: string): string {
  const quoted = /["“]([^"”]{5,200})["”]/.exec(text);
  if (quoted) return tidy(quoted[1]);
  const after = new RegExp(String.raw`\b(?:address|at|of)\s+(\d[\w/-]*\s+[^?!\n]{3,180}?)(?=\s+(?:and|to|then)\s+(?:confirm|check|see|tell|find|bring|look|report)|\s*,?\s+(?:for|on|in|under)\s+(?:the\s+)?(?:claim|case|policy)\b|\s*[?!:;]|\s+(?:is|whether|if)\s+there|\s*\.(?:\s|$)|$)`, 'i').exec(text);
  if (after) return tidy(after[1]);
  const street = new RegExp(String.raw`\b(\d+[a-z]?\s+(?:[A-Z][\w'-]*\s+){1,4}${STREET}\b(?:\s*,\s*[A-Z][\w' -]{1,40}){0,3})`, 'i').exec(text);
  if (street) return tidy(street[1]);
  return '';
}

/** Pure: map a chat message to a property look proposal, or null. */
export function detectPropertyLook(text: string): PropertyLookIntent | null {
  const t = text.toLowerCase();
  if (!PROPERTY.test(t)) return null;
  if (!LOOK.test(t) && !MAPWORDS.test(t)) return null;
  const address = extractAddress(text);
  if (address.length < 5 || address.length > 200 || !/\d/.test(address) && !STREET_WORD.test(address)) return null;
  const claim = [...text.matchAll(CLAIM)].find((x) => /\d/.test(x[1]));
  return {
    address,
    claimRef: claim ? claim[1] : '',
    mentionsGoogle: /\bgoogle\b/.test(t),
    summary: `Look at ${address}: is there a building, or open land?`,
  };
}

export const PROPERTY_LOOK_STEPS = (radius = 25) => [
  'Find the address on the map (the address check).',
  'Open openstreetmap.org in a real browser on the server, type the address in the search box and click the result. A screenshot at each step.',
  `Zoom to the spot and draw a ${radius} m ring. Open building data (OpenStreetMap, plus Google Open Buildings when loaded) says whether a building stands inside it.`,
  'Bring back the answer and the screenshots. You record what you see.',
];

export const GOOGLE_NOTE = 'I use the open map (OpenStreetMap) and open building data, not the Google Earth website: Google\'s terms do not allow a robot to drive Google Earth or keep its pictures. Google\'s own Open Buildings data, drawn from satellite photos, is used when it is loaded.';
