// Runtime sizing profiles for the independent research worker.
// "standard" keeps the reviewed defaults. "small" is for free/low-memory hosts
// (about 512 MB-1 GB RAM, 1 shared vCPU). It never relaxes security controls:
// the Chromium sandbox, robots/terms policy, DNS pinning, script blocking and
// "no CAPTCHA/bot-check bypass" rules are identical in both profiles.

/** Chromium switches that reduce memory/CPU use only. None disables the
 * sandbox, site isolation, TLS checks or the static-document restrictions. */
export const LOW_MEMORY_CHROMIUM_FLAGS = Object.freeze([
  "--disable-gpu",
  "--disable-software-rasterizer",
  "--renderer-process-limit=1",
  "--disable-features=Translate,MediaRouter,OptimizationHints,BackForwardCache,AutofillServerCommunication,InterestFeedContentSuggestions",
  "--js-flags=--max-old-space-size=128",
  "--disk-cache-size=1",
  "--media-cache-size=1",
  "--blink-settings=imagesEnabled=false",
  "--mute-audio",
  "--disable-breakpad",
  "--window-size=1024,768",
]);

const PROFILES = Object.freeze({
  standard: Object.freeze({
    name: "standard",
    maxConcurrentJobs: 1,
    maxQueuedJobs: 200,
    perScopeRequestConcurrency: 4,
    jobTimeoutMs: 60000,
    pdfHeapMb: 384,
    mcpHeapMb: null,
    chromiumExtraArgs: Object.freeze([]),
  }),
  small: Object.freeze({
    name: "small",
    maxConcurrentJobs: 1,
    maxQueuedJobs: 10,
    perScopeRequestConcurrency: 2,
    // Slow shared CPUs need more wall time; still bounded.
    jobTimeoutMs: 90000,
    pdfHeapMb: 128,
    mcpHeapMb: 96,
    chromiumExtraArgs: LOW_MEMORY_CHROMIUM_FLAGS,
  }),
});

/** Unknown values fail closed instead of silently using a default. */
export function researchProfile(env = process.env) {
  const value = env.RESEARCH_PROFILE || "standard";
  const profile = PROFILES[value];
  if (!profile) throw Error("RESEARCH_PROFILE must be 'standard' or 'small'");
  return profile;
}
