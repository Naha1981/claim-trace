# Map-route correction and design-verification boundary

Date: 2026-11-29.

## User-reported mismatch

The attached two-page PDF, `screencapture-claimtrace-nahalabs-co-za-map-preview-2026-11-29-10_58_06.pdf`, shows the legacy standalone map page without the enterprise header/sidebar. It is a capture of the reported current screen, not an authoritative target design. The original 21-screen HTML design pack is not present in the checkout or the current attachment list. Earlier app audit screenshots are not a substitute for that target pack.

## Corrected now

- Removed `/map-preview`'s special-case mount in `src/main.tsx`.
- Registered `/map-preview` as an application route and added it to primary navigation/command search.
- Rendered the map through `LayoutShell` in `src/App.tsx`, using the existing map component in embedded mode. Direct navigation, module search and refresh now retain the enterprise shell.
- Preserved public/sample access, existing captures/downloads, source attribution and original map behavior. No map, bank, registry, ownership or address verification is invented.
- Suppressed the inapplicable overview-export action on the public map page. An unperformed Vault check is labelled `NOT CHECKED`, not a failed or successful chain verification.
- Replaced the browser test's hand-maintained route list with the application's route registry. All 28 primary registered routes now have desktop/mobile render/refresh coverage and an assertion that the enterprise shell is present. Intentional guided public `/review/*` pages are not application workspace routes and are not represented as matched design screens.
- Added a focused direct-entry/command-search/refresh map regression.

## Measured verification

Node 24.13.0 `npm run check` passed: TypeScript, zero ESLint errors (eight existing warnings), zero reported audit vulnerabilities, 384 automated engine/server/tool/workflow tests, production build, and 76 browser tests.

## Not completed or claimed

This is a structural routing correction, **not a redesign of the map page's central content and not completion of all 21 target designs**. The map's legacy content arrangement remains pending comparison with the supplied target. The new workspaces from earlier commits are functional additions; their presence does not establish exact visual fidelity to the user's HTML.

Exact screen-by-screen reconciliation is blocked pending the original target HTML/assets or target screenshots, requested from the user. After receiving them, map each target screen/state to its route/component, apply the supplied layout rather than substitute a new interpretation, and compare desktop/mobile/light/dark views against the targets. Keep functional checks separate from visual sign-off.

The user's PDF names the public `claimtrace.nahalabs.co.za` domain. Branch/PR changes do not deploy themselves to that domain. No production deployment or merge was performed here; existing PR/main conflicts were not silently resolved by discarding changes.
