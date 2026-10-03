# WI-091 — Provider model management

English | [中文](2026-10-04-wi-091-provider-models.zh.md)

- Type: Discussion
- Status: Active
- Created: 2026-10-04
- Authority: Prepare proposal and source-reading evidence, not approved implementation or runtime verification
- Related: [ACTIVE](../../ACTIVE.md), [collaboration](../guides/agent-collaboration.md), [architecture](../architecture/vscode-extension-architecture.md#provider-configuration-and-saved-defaults)

## Request and approval

The maintainer requests adding/editing provider models, context, maximum input length and model-specific reasoning controls. This is a PI-GAP-18 slice. One agent, WIP=1; initial worktree and index were clean. No commit, dependency upgrade, credential access, external model request or application code change. Proposal confirmation remains pending before Build. PRD assessment: user-visible; bilingual requirements and the message contract must describe the confirmed slice before implementation. Gate none, decision none for reusing the existing endpoint writer and public model format; a separate input limiter remains an unresolved design, not silently approved scope.

## Evidence — source reading, October 4, 2026

- [Endpoint writer](../../src/extension/models/customEndpoints.ts) currently creates `models: [{ id }]`; [Settings](../../src/webview/settings/index.tsx) ProviderDetail has credential/removal actions but no model editor. Existing [endpoint scenarios](../../src/extension/models/tests/custom-endpoints.spec.ts) cover single-model creation and refusal behavior, not this feature.
- [Package manifest](../../package.json) pins pi-ai and pi-coding-agent to 0.86.1; installed coding-agent package also reports 0.86.1. Its public `node_modules/@earendil-works/pi-coding-agent/docs/models.md` documents a provider `models` array, `contextWindow` (context tokens), `maxTokens` (maximum output tokens), `reasoning` and `thinkingLevelMap`. The installed pi-ai `dist/types.d.ts` Model interface has no separate maximum input token property. This is a schema finding, not evidence of runtime enforcement of arbitrary input budgets.
- Public model docs describe mapping keys off/minimal/low/medium/high/xhigh/max; omitted keys inherit defaults (extended xhigh/max remain unsupported), strings map to provider values, null marks unsupported levels. Do not flatten these three states or assume every model supports every key. [ProviderConfig](../../src/extension/models/providerConfig.ts) already calls public `getSupportedThinkingLevels` and `clampThinkingLevel` for selectors.
- The sibling pi checkout was inspected read-only at `2b0a123de98318c2ff8069661721ce0c3794c34e`; the installed pinned package documentation is the version-specific authority. Web lookup and attempted official GitHub/raw documentation reads returned no usable content; no external community example was verified. No upstream changes are proposed.

## Proposed slice — pending confirmation

1. Add a model list plus Add/Edit entry in custom-provider detail, including the pictured hellocode provider. Allow multiple distinct IDs and edit existing entries. Preserve credentials, other providers, other models and unknown fields; do not replace the whole provider. Built-in model overrides, model deletion, endpoint/API changes, headers, prices and arbitrary request parameters are not included in this first slice.
2. Edit ID on addition, display name, context tokens and maximum output tokens. Existing model identity stays fixed during edit. Blank optional fields retain documented defaults/inheritance rather than invented values; require finite positive integer token values. Explain that these values describe configured capabilities, not an increase in the service's actual limits.
3. Per model, expose reasoning support and an advanced level map with inherit/unsupported/explicit provider value states. Keep current/default thinking selection separate from capability configuration and refresh available levels after save. A model that cannot disable reasoning must be representable. Mapping cannot prove a proxy accepts the claimed value.
4. Do not label maximum output as maximum input. Recommended first slice shows context and output limits and explains input shares context with history, tools, reasoning and output. An independently enforced maximum input setting requires a separately confirmed token-counting/admission design; a text-character limit or context-minus-output number is not exact input enforcement.
5. Reuse host validation and the existing canonical-path lock/transaction. Only a secret-free allowlisted model DTO crosses the Webview boundary. Refresh public model registry and saved/live selections via existing lifecycle coordination; reject unsafe busy/stale writes, preserve unsaved form input on errors, and do not restart or resend active work silently.

Expected paths: `src/webview/settings/`, i18n, host contracts/bridge, `src/extension/models/` and existing model/lifecycle seams only as needed; bilingual PRD/reference updates. No sibling edits, dependency upgrades or unrelated pending gaps.

## Failure modes and acceptance before code

Failures to cover: duplicate/invalid IDs; invalid or overflow token values; unsupported map levels and lost inheritance; malformed existing file; unknown-field/credential loss; concurrent external writes or lock contention; cancelled form; missing auth; refresh failure after a committed save; stale catalog/default selection; active-reply replacement; narrow layout, keyboard/focus or localization regressions. Keep committed-but-not-refreshed state distinguishable from save refusal.

After approval, define the end-to-end scenario before implementation: create two models on one isolated provider, edit one model, verify unrelated/unknown configuration remains, reload through actual pinned pi public APIs, select each model and observe differing thinking options and configured token metadata. Include refusal/recovery cases and a loopback provider if request-value evidence is needed; no paid call. Retain repeatable reports and sanitized configuration/request artifacts under an ignored output directory. Run compile/lint and relevant repository checks, plus docs:verify. Browser evidence is separate from real macOS F5 and installed-VSIX behavior; no acceptance is claimed from source inspection or mocks.

## Handoff

Research and proposal only. Pending maintainer confirmation of the slice, especially whether “maximum input” means context capacity or a separate hard input ceiling. No implementation or runtime/host acceptance yet.
