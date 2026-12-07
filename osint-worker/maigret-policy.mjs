// Builds the REVIEWED subset of the pinned upstream Maigret site database.
// Upstream Maigret 0.6.7 can emulate browser TLS fingerprints "to bypass WAF",
// use Cloudflare-solver gateways, activation tokens, cookies and custom auth
// headers. ClaimTrace never bypasses bot protection or access controls, so any
// site needing those features is removed BEFORE Maigret sees the database.
export const MAIGRET_VERSION = "0.6.7";
export const MAIGRET_UPSTREAM_DATA_SHA256 =
  "99e70fe7167b1c884a221d41f8a1815e40ca1db7a07581b6b401fd590e5b6fa4";

/** Site categories never searched: sexual content, dating, gambling, health,
 * religion/beliefs, crime/hacking markets and anonymity networks. These would
 * reveal special personal information (POPIA s26) or are unlawful sources. */
export const EXCLUDED_TAGS = Object.freeze([
  "porn",
  "erotic",
  "dating",
  "webcam",
  "gambling",
  "medicine",
  "psychology",
  "religion",
  "esoteric",
  "cybercriminal",
  "hacking",
  "tor",
  "i2p",
  "torrent",
  "firearms",
  "parenting",
  // Added 2026-12-07: affiliation (military), location check-ins (geosocial)
  // and wealth/lifestyle inference (crypto, nft, trading) are out of scope.
  "military",
  "geosocial",
  "crypto",
  "nft",
  "trading",
]);

/** Only these per-site keys are understood and allowed. Anything else
 * (protection, headers, activation, requestPayload, cookies, mirrors,
 * similarSearch, protocol, type...) excludes the site. */
const ALLOWED_SITE_KEYS = new Set([
  "url",
  "urlMain",
  "urlSubpath",
  "urlProbe",
  "checkType",
  "usernameClaimed",
  "usernameUnclaimed",
  "tags",
  "alexaRank",
  "absenceStrs",
  "presenseStrs",
  "engine",
  "regexCheck",
  "errors",
  "errorUrl",
  "ignore403",
  "caseSentitive",
  "encoding",
  "requestHeadOnly",
  "source",
  "disabled",
]);
const ALLOWED_ENGINE_SITE_KEYS = new Set([
  "absenceStrs",
  "presenseStrs",
  "checkType",
  "ignore403",
  "url",
  "urlProbe",
  "regexCheck",
  "errors",
  "requestHeadOnly",
  "alexaRank",
  "urlMain",
]);

function exclusion(name, site, engines) {
  if (site.disabled === true) return "disabled_upstream";
  for (const key of Object.keys(site))
    if (!ALLOWED_SITE_KEYS.has(key)) return "unreviewed_feature:" + key;
  const tags = Array.isArray(site.tags) ? site.tags : [];
  const bad = tags.find((t) => EXCLUDED_TAGS.includes(t));
  if (bad) return "excluded_category:" + bad;
  if (site.engine) {
    const engine = engines[site.engine];
    if (!engine) return "unknown_engine";
    for (const key of Object.keys(engine.site || {}))
      if (!ALLOWED_ENGINE_SITE_KEYS.has(key))
        return "unreviewed_engine_feature:" + key;
  }
  const main = String(site.urlMain || "");
  if (!/^https:\/\/[^/]+/i.test(main)) return "no_https_main_url";
  const template = String(site.url || site.urlProbe || "");
  if (template && !/^(?:https:\/\/|\{urlMain\})/i.test(template))
    return "non_https_profile_url";
  if (!name || name.length > 120) return "invalid_name";
  return null;
}

/** @returns {{ db: { sites: Record<string, any>, engines: Record<string, any>, tags: string[] }, summary: { upstream_sites: number, kept: number, excluded: Record<string, number> } }} */
export function buildReviewedDatabase(upstream) {
  if (!upstream || typeof upstream.sites !== "object")
    throw Error("MAIGRET_DATABASE_INVALID");
  const engines = upstream.engines || {};
  const sites = {};
  const excluded = {};
  for (const [name, site] of Object.entries(upstream.sites)) {
    const reason = exclusion(name, site, engines);
    if (reason) {
      const group = reason.split(":")[0];
      excluded[group] = (excluded[group] || 0) + 1;
      continue;
    }
    sites[name] = site;
  }
  const usedEngines = {};
  for (const s of Object.values(sites))
    if (s.engine) usedEngines[s.engine] = engines[s.engine];
  return {
    db: { sites, engines: usedEngines, tags: upstream.tags || [] },
    summary: {
      upstream_sites: Object.keys(upstream.sites).length,
      kept: Object.keys(sites).length,
      excluded,
    },
  };
}
