// Reviewed site list for Social Analyzer 0.45, built from the hash-pinned
// upstream sites.json. Same principles as the Maigret policy: no adult,
// dating, health, religion, gambling, finance/crypto, military/firearms,
// children/parenting or uncategorised sites; https only.
export const SOCIAL_ANALYZER_VERSION = "0.45";
export const SOCIAL_ANALYZER_WHEEL_SHA256 =
  "3f47114ceb1e5c4adeddf4dff67c50e9a96dbd379b403caad2608e6b24ff7a7b";
export const SOCIAL_ANALYZER_SITES_SHA256 =
  "c65079cba29e3fd91177033e6541ae6e4ee7a9f955892813ce86b2bab9f4defb";

export const EXCLUDED_TYPE_PATTERN =
  /adult|porn|sex|romance|relationship|dating|health|medic|religio|spiritual|faith|gambl|betting|casino|finance|banking|crypto|invest|trading|military|firearm|weapon|gun|politic|government|law and government|child|parent|kids|lgbt|tobacco|alcohol|drug|cannabis/i;

function reason(site) {
  if (String(site.nsfw).toLowerCase() !== "false") return "nsfw";
  if (!site.type || !String(site.type).trim()) return "uncategorised";
  if (EXCLUDED_TYPE_PATTERN.test(site.type)) return "excluded_category";
  if (site.status !== undefined) return "upstream_status_flag";
  let url;
  try {
    url = new URL(String(site.url).replace("{username}", "claimtrace-probe"));
  } catch {
    return "invalid_url";
  }
  if (url.protocol !== "https:" || url.username || url.password) return "non_https_url";
  if (!String(site.url).includes("{username}")) return "no_username_placeholder";
  if (!Array.isArray(site.detections) || !site.detections.length) return "no_detections";
  return null;
}

/** @returns {{ data: any, summary: { upstream_sites: number, kept: number, excluded: Record<string, number> } }} */
export function buildReviewedSites(upstream) {
  const excluded = {};
  const kept = [];
  for (const site of upstream.websites_entries || []) {
    const why = reason(site);
    if (why) excluded[why] = (excluded[why] || 0) + 1;
    else kept.push({ ...site, selected: "false" });
  }
  return {
    data: {
      project: upstream.project,
      websites_entries: kept,
      shared_detections: upstream.shared_detections,
      generic_detection: upstream.generic_detection,
    },
    summary: { upstream_sites: (upstream.websites_entries || []).length, kept: kept.length, excluded },
  };
}
