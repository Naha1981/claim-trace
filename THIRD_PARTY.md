# Third-party notices

ClaimTrace includes or adapts work from the projects below. Each keeps its own licence.
This file is kept with every build and every deployment of ClaimTrace.

## OpenMausBot (Apache License 2.0)

- **Source:** https://github.com/milind-soni/OpenMausBot, checked at commit `c2c027d` (13 Dec 2026).
- **Licence:** Apache License, Version 2.0. Full text: `external-research/notices/openmausbot-LICENSE`.
- **What ClaimTrace uses:** design and workflow patterns (bots with their own chat, approval cards,
  presets, scheduled drafts, memory and skills), adapted in ClaimTrace's own code. Adapted files
  say so in a comment at the top, as Apache 2.0 section 4 requires for changed files.
- **What ClaimTrace does not use:** the `enterprise/` folder, which is *not* Apache 2.0
  (source-available, paid licence). It is never copied into this repository or any build.
- **Name and mascot:** "OpenMausBot", "MausBot" and the mascot belong to Supamaus Software
  Private Limited. ClaimTrace does not use them in its product. Our assistant is called
  **ClaimTrace Assistant**. Naming OpenMausBot here is attribution only, and does not mean
  OpenMausBot endorses ClaimTrace.

### OpenMausBot NOTICE file (copied unchanged)

The NOTICE below includes OpenMausBot's own attributions (for example T3 Code, MIT License).

```text
OpenMausBot
Copyright 2026 Milind Soni and OpenMausBot contributors

OpenMausBot was relicensed from the MIT License to the Apache License,
Version 2.0, with the consent of all contributors whose copyright was
incorporated before the transition.

The Google Antigravity ACP integration adapts release, installation, profile,
authentication, sign-out, session setup, client name, turn-outcome,
usage-limit, and runtime temporary-folder behavior from T3 Code, Copyright 2026 T3 Tools Inc., used under the MIT License
(third_party/t3-code/LICENSE).

Selected-text citation matching adapts T3 Code's assistant citation selection,
Copyright 2026 T3 Tools Inc., used under the MIT License.

Streaming reply rendering (src/state/live-reply.ts), its Markdown block
splitting (src/lib/markdown-stream-blocks.ts), the transcript's follow and
per-visit scroll restore (src/lib/transcript-follow.ts), and the server's
per-message ids for streamed reply text (server/harness/text-items.ts) adapt
T3 Code's chat timeline, provider text-delta coalescing and ACP assistant
segments, Copyright 2026 T3 Tools Inc., used under the MIT License
(third_party/t3-code/LICENSE).

The egress gate for the bots' browser (server/browser/egress/) adapts T3 Code's
public-only SOCKS5 proxy for HTML previews and the Linux listener-ownership
scan of its preview port scanner, Copyright 2026 T3 Tools Inc., used under the
MIT License (third_party/t3-code/LICENSE).

The updatable model manifest (server/model-manifest/) adapts the model manifest
cache and schema of an MIT-licensed project, Copyright 2026 T3 Tools Inc., used
under the MIT License (third_party/t3-code/LICENSE).

The remote access diagnosis (src/lib/remote-access-diagnosis.ts) adapts the
connection diagnosis model (packages/client-runtime/src/connection/diagnosis.ts)
of an MIT-licensed project, Copyright 2026 T3 Tools Inc., used under the MIT
License (third_party/t3-code/LICENSE).

Prompt-cache keep-warm (server/cache-keepwarm.ts and
server/drivers/claude-keepwarm.ts) ports the design of Cache Tax,
https://github.com/karanb192/claude-code-mods, Copyright (c) 2026 Karan
Bansal, used under the MIT License (third_party/cache-tax/LICENSE).

Moving a Grok Bot (shared/grok-import.ts and server/grok-local.ts) adapts the
export message, reader repairs, credential refusal and desktop cache reading of
the agent-importers plugin in hermes-official-plugins,
https://github.com/NousResearch/hermes-official-plugins, Copyright (c) 2026
Nous Research, used under the MIT License: Permission is hereby granted, free
of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use, copy, modify,
merge, publish, distribute, sublicense, and/or sell copies of the Software, and
to permit persons to whom the Software is furnished to do so, subject to the
following conditions: The above copyright notice and this permission notice
shall be included in all copies or substantial portions of the Software. THE
SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

The secure phone credential transport uses @hpke/core and @hpke/common from
hpke-js, Copyright 2023-2024 Ajitomi Daisuke, used under the MIT License.

Script Skill Burgers (server/skill-burger/script/) run in psychoscript,
Copyright (c) 2026 Anomaly, used under the MIT License
(third_party/psychoscript/psychoscript-LICENSE.txt), which parses programs with
acorn, Copyright (C) 2012-2022 by various contributors (see AUTHORS), used under the MIT License
(third_party/psychoscript/acorn-LICENSE.txt).

The Android companion app bundles a prebuilt WebRTC library for Live calls
(io.github.webrtc-sdk:android), built from the WebRTC project, Copyright (c)
2011, The WebRTC project authors, used under the BSD 3-Clause License. WebRTC
includes third-party components under their own licenses, listed with the
library.

Selected provider icon paths are from Simple Icons, used under CC0 1.0.
The Cohere and Z.ai provider icon paths are from Lobe Icons, Copyright 2023 LobeHub,
used under the MIT License.

The Cursor provider mark (src/components/CursorMark.tsx) adapts the Cursor
provider icon path of T3 Code (packages/provider-cursor/src/client.ts),
Copyright 2026 T3 Tools Inc., used under the MIT License
(third_party/t3-code/LICENSE). The mark is Cursor's trademark and is shown
only to identify the Cursor provider.

The model provider catalog bundles provider and model data from models.dev,
https://github.com/anomalyco/models.dev, Copyright (c) 2025 models.dev, used
under the MIT License. Its cache and refresh logic is adapted from OpenCode,
https://github.com/anomalyco/opencode, Copyright (c) 2025 opencode, used under
the MIT License. The full license texts are in third_party/models-dev/LICENSE
and third_party/opencode/LICENSE.

The browser driver's US keyboard layout and key-event rules
(server/browser/cdp/keyboard.ts) come from Puppeteer, Copyright 2017 Google
Inc., used under the Apache License, Version 2.0 (third_party/puppeteer).

The browser driver's action semantics, error messages, limits and test cases,
its copy capture and its browser host diagnosis adapt T3 Code's server
browser (apps/server/src/preview), Copyright 2026 T3 Tools Inc., used under
the MIT License (third_party/t3-code/LICENSE).

The bots' browser service on that driver (server/browser/) adapts T3 Code's
server browser and preview tools: its session control, tab lifecycle,
viewers and screencast pacing, tool definitions and snapshot bound
(apps/server/src/preview and apps/server/src/mcp), Copyright 2026 T3 Tools
Inc., used under the MIT License (third_party/t3-code/LICENSE).

The input gate of the bots' browser desktop view
(server/browser/desktop/rfb-filter.ts) adapts the RFB client-message filter of
Hermes Agent, https://github.com/NousResearch/hermes-agent, Copyright (c) 2025
Nous Research, used under the MIT License (third_party/hermes-agent/LICENSE).

The social post previews template (skills/social-posts/posts.html) adapts the
post card markup and platform styling of MiniMock,
https://github.com/minianon/MiniMock, Copyright (c) 2026 Tushar Bhardwaj, used
under the MIT License (third_party/minimock/LICENSE). Its icon paths are from
Lucide, https://lucide.dev, Copyright Lucide Contributors, used under the ISC
License; the template carries both notices, so every copy of it keeps them.

The browser desktop viewer bundles the unmodified noVNC 1.7.0 library,
Copyright the noVNC authors, under MPL-2.0 and its accompanying licenses.
Attribution, license terms and the corresponding source location are in
public/novnc-NOTICE.txt (novnc-NOTICE.txt in the built UI).
The iOS companion app bundles a prebuilt WebRTC library for Live calls
(stasel/WebRTC), built from the WebRTC project, Copyright (c) 2011, The WebRTC
project authors, used under the BSD 3-Clause License. WebRTC includes
third-party components under their own licenses, listed with the library.

The meeting bot (server/meetings/meetbot.ts) adapts parts of the Google Meet and
Microsoft Teams page handling of Vexa, https://github.com/vexa-ai/vexa (its
meeting join, Google Meet capture and Teams capture modules): lobby, refusal
and removal wording, chat panel and message selectors, speaking indicators and
Teams' display-name rule. Copyright 2025-2026 Vexa.ai Inc. and the Vexa
contributors, used under the Apache License, Version 2.0
(third_party/vexa/LICENSE). The adapted parts were rewritten in our own code;
no Vexa file is included unmodified.

The object avatars bots can wear include the engine and avatar definitions of
Open Bot Avatar 0.3.0, with the changes its vendored README lists,
https://github.com/DominikScholz/open-bot-avatar, Copyright (c) 2026 Dominik
Scholz, used under the MIT License
(packages/phone-protocol/src/open-bot-avatar/LICENSE).

The Grok Build engine (server/drivers/grok-build/) runs Cursor's @cursor/sdk,
https://www.npmjs.com/package/@cursor/sdk, Copyright Anysphere, Inc. It is
proprietary software, not open source, used under Cursor's Terms of Service,
https://cursor.com/terms-of-service. The desktop app ships it unmodified with
its platform package; it is not covered by this project's license.

The Pointer helper (native/pointer) links WhisperKit, Copyright 2024 Argmax,
Inc., used under the MIT License (third_party/whisperkit/LICENSE), with
portions derived from swift-transformers, Copyright 2022 Hugging Face SAS, used
under the Apache License, Version 2.0 (third_party/whisperkit/NOTICES), and
FluidAudio, Copyright FluidInference, used under the Apache License, Version
2.0 (third_party/fluidaudio/LICENSE), with its fastcluster code under the
BSD 2-Clause License (third_party/fluidaudio/fastcluster-LICENSE.md). No speech
model ships with the app: on request it downloads OpenAI's Whisper models as
converted to Core ML by Argmax (MIT License) with OpenAI's tokenizer files
(Apache License, Version 2.0), and NVIDIA's Parakeet TDT 0.6B v3 as converted
to Core ML by FluidInference, used under the Creative Commons Attribution 4.0
International License and credited to NVIDIA where Settings lists it.
```

## claims-agents (Apache License 2.0), 11 playbooks wired through the bridge

- **Source:** Naha1981/claims-agents (private), commit `caff40b` (28 Nov 2026), built from the
  OpenMausBot Apache 2.0 core. Package `naha-claims-integrity` 1.0.0 with 11 customer playbooks.
- **Copied unchanged** from `runtime.tar.gz` into `vendor/claims-agents/`: `claims-package.json`
  (the playbooks; the package marks its prompt content "Proprietary prompt content"), `LICENSE`
  (Apache License 2.0), `NOTICE` (OpenMausBot, Copyright 2026 Milind Soni and OpenMausBot
  contributors, and the third-party notices it lists) and `LICENSING.md`. Their SHA-256 hashes are in
  `vendor/claims-agents/UPSTREAM.json` and a test fails if any byte changes. They are not edited,
  removed or relicensed.
- **Not copied:** the engine, its web UI (and the noVNC notice that belongs to it), the generic skills
  and the enterprise directory. The engine is not run; ClaimTrace's bridge
  (`server/claimsAgentsBridge.ts`) reads each playbook from the package file and uses ClaimTrace's
  own AI connection. The OpenMausBot name and mascot are not shown (Apache 2.0 section 6).

## Security gate tools (13 Dec 2026)

- **cloudflare/security-audit-skill (MIT License)**, commit `0af7d42`. `validate-findings.cjs` and
  `report-schema.json` are copied unchanged into `security/vendor/cloudflare-security-audit/`,
  with the licence beside them (`security/vendor/cloudflare-security-audit/LICENSE`,
  Copyright (c) 2025-2026 Cloudflare, Inc.). Only the findings schema and validator are used; its
  paid AI review is not.
- **cdmx-in/security-review (MIT License)**, commit `a8a5380`, Copyright (c) 2026 Codemax IT
  Solutions Pvt. Ltd. Its method is followed (local engine, findings traced to a real file and
  line); no file is copied.
- **semgrep 1.187.0 (LGPL-2.1)**, **gitleaks 8.30.1 (MIT)**, **trufflehog 3.100.1 (AGPL-3.0)**,
  **trivy 0.76.2 (Apache-2.0)** and **osv-scanner 2.7.1 (Apache-2.0)** are downloaded by the CI
  runner at those versions, checked against their published sha256, and run there. None is
  shipped in the product.
- **semgrep-rules** (Semgrep Rules License v1.0), commit `a5ad1714`: fetched by the CI runner at
  that commit for internal scanning only, never copied into this repository or redistributed.

## Register checks (Phase E)

- No browser automation is used for register checks. The person opens and searches each
  register in their own browser; ClaimTrace only records the page, the time and their screenshot.

## Property agent (14 Dec 2026)

- **playwright-core 1.65.1** (Apache License 2.0, Microsoft): a production dependency again, used
  only by the property agent (`server/propertyAgent.ts`) to drive a headless Chromium on the open map.
  Chromium headless shell is downloaded at build time by `playwright-core` (BSD-style Chromium
  licence and its bundled notices); it is not stored in this repository.
- **OpenStreetMap** data and map tiles: © OpenStreetMap contributors, Open Database Licence (ODbL)
  1.0. The agent opens openstreetmap.org under its Tile Usage Policy and Nominatim Usage Policy: one
  look at a time, an identifying user agent (`ClaimTrace-property-agent/1.0`), no bulk use. Building
  data is read through the Overpass API (ODbL). The map pages in the screenshots carry
  OpenStreetMap's own attribution.
- **Google Open Buildings v3**: © Google, CC BY 4.0 or ODbL 1.0 (the user's choice). Attribution
  is kept in the buildings file header (`scripts/import-buildings.ts --attribution`), and the source
  is named in each answer.
- **Microsoft Global ML Building Footprints**: © Microsoft, ODbL 1.0 (older releases CDLA
  Permissive 2.0).
- Aerial photo tiles are not used unless `CLAIMTRACE_AERIAL_TILES_URL` is set by an insurer
  licensed to use them.

## Other notices

Notices for the external research worker and its dependencies stay in `external-research/notices/`.
npm package licences are checked in CI by `npm run check:licenses`.
