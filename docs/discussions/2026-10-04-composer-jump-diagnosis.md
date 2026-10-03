# Composer jump — bounded diagnosis

English | [中文](2026-10-04-composer-jump-diagnosis.zh.md)

- Type: Discussion
- Status: Active
- Created: 2026-10-04
- Authority: diagnostic evidence, including a reproduced layout mechanism; not implementation approval
- Related: [discussion index](README.md), [testing guide](../guides/agent/testing.md)

## Request and boundary

The maintainer reports the Pi sidebar composer briefly jumping to another view and back while typing, and authorizes recording and frame-by-frame position, size and scroll diagnostics. The screenshot was initially misidentified as Codex; that application's logs are unrelated and withdrawn as evidence. No application implementation, dependency, installation, credential or real model request is authorized or changed here. Preserve the unrelated WI-091 proposal and ACTIVE edits; this investigation does not advance that WI or create a second Build item.

## Feedback loop and local artifacts

At source HEAD `191b523b103488b284d661f5cf52409571c81e7a`, with pre-existing documentation edits, a temporary harness mounts the production `mountChat` composition in isolated Chrome with synthetic `PreviewBridge` state. The executable Webview sources were not changed. Before any product fix, the diagnostic criteria cover a position/height or scroll excursion returning within the next 14 sampled frames, textarea replacement, and accidental submission. Normal multiline growth is not classified as a jump merely because its height changes.

Local, Git-ignored output: `out/diagnostics/composer-jump-2026-10-04/`. From this checkout run:

```sh
node out/diagnostics/composer-jump-2026-10-04/diagnose.cjs
```

The harness owns its loopback-only Vite server on port 5197 and isolated browser, closing both on completion. It uses already-present local Chrome, Playwright and Homebrew ffmpeg; machine paths stay in ignored output. Artifacts include `report.json`, six `frames-<width>-<scenario>.json` traces, screenshots, a recorded browser video, and `detector-control.json`. A labeled, artificial 30-pixel excursion validates detection; it is not a reproduction of the reported defect. The local script is not a new repository test lane and is not distributed with the extension.

## Initial browser checkpoint and adverse attempts

- Six browser cases: widths 320/560 pixels and empty/ready/long-history scenarios. Each exercises sequential English typing, direct Chinese character insertion, and wrapped long text. No submission, textarea replacement or sampled jump-and-return was detected. No page error was recorded.
- The artificial detector self-check was detected. This demonstrates the detector can fail on a sampled excursion, not that it can catch every form of flashing.
- Initial video creation failed because Playwright's expected ffmpeg executable was missing. A local ignored cache link to already-installed ffmpeg enabled recording without downloading or changing global settings. A subsequent longer browser attempt terminated before completing its matrix; it is not counted as passed. Shorter complete runs are retained separately.
- Real VS Code developer tools were opened and the Pi `active-frame` selected. The console blocked pasting the temporary probe with its safety warning. No bypass was performed, probe installation was not confirmed, and developer tools were closed to restore the layout. Earlier native screenshot/QuickTime attempts did not produce a recording.

## Limits of the initial checkpoint

**At this initial checkpoint, the root cause was unknown and the defect was not reproduced.** The subsequent native-video and controlled-latency evidence below supersedes that diagnostic conclusion. Browser video is not native VS Code, F5, installed-VSIX or native macOS IME evidence. Direct Chinese insertion does not exercise the input method's candidate session. Frame sampling can miss within-frame resize and compositor-only flashing. The isolated synthetic bridge does not establish real host acknowledgement behavior or identity with the installed extension bundle.

At that checkpoint, the missing evidence was a trace or recording from the actual Pi Webview during the reported event. Installing the prepared runtime-only probe through the console requires the maintainer to handle its safety warning personally; do not bypass it, change security settings or infer permission to patch product code. Do not present untested layout, React or GPU theories as findings.

## Native recording and controlled reproduction — October 4, 2026

The maintainer subsequently supplied a 19.035-second native VS Code recording (1084 × 1584; 883 decoded frames with variable timestamps). Local pixel analysis found 33 upward-and-return episodes. At 7.183/7.200/7.217 seconds, consecutive frames show the normal composer, the composer shifted upward with **Synchronizing draft…** below it, and the restored composer. Many excursions last approximately 16.7 ms. The upward displacement is about 50 recording pixels, not a CSS-pixel measurement. The welcome area also moves; the header does not switch to another page. Native keyframes, an annotated comparison and frame metrics are retained under the ignored diagnostic directory's `native-video/` subdirectory.

The current source explains this observed mechanism:

- [Client draft synchronization](../../src/webview/client/webview-client.ts) sets `synchronizing` while an `updateDraft` acknowledgement is pending.
- [Candidate footer](../../src/webview/chat/candidate.tsx) conditionally inserts a `.candidate__sync` paragraph **after the composer** while a non-empty draft synchronizes.
- [Footer CSS](../../src/webview/chat/candidate.css) leaves this paragraph in normal flow with a top margin. Its insertion increases footer height, pushes the composer upward and reduces the conversation area; removal reverses the layout.
- [PreviewBridge](../../src/webview/preview/preview-bridge.ts) acknowledges `updateDraft` synchronously, explaining why the original preview-backed cases did not render the transient row.

A minimal browser replay preserves the production client/composition, changes only synthetic draft acknowledgement latency, and types six English characters 95 ms apart. Immediate acknowledgement reports zero jump detections and one textarea node. A 60 ms acknowledgement delay reports eleven excursion detections, still one node, with textarea height unchanged at 60 CSS pixels and its top alternating between 611 and 585.609375. All six full delayed cases also captured excursions. A diagnostic-only control kept the same 60 ms acknowledgement delay but hid only the sync paragraph in the isolated page: zero excursions were detected. This isolates that row as the layout trigger; hiding feedback outright is not the proposed product repair. The stable-layout assertion exits 0 for immediate acknowledgement and **1 for delayed acknowledgement** while this defect exists. This is an actual red-capable feedback loop, not a unit test added after a product change.

Local command:

```sh
PI_DIAG_ACK_MS=60 PI_DIAG_ASSERT_STABLE=1 node out/diagnostics/composer-jump-2026-10-04/reproduce.cjs
```

The first delayed experiment used continuous faster typing; synchronization stayed pending across several characters, so its short return-window detector did not label the longer excursion. It is retained as an adverse diagnostic attempt, not proof of stability. Separating keystrokes exposed each synchronization/acknowledgement cycle.

**Conclusion:** a reproducible normal-flow synchronization-status layout defect matches the native recording. No textarea replacement, native-IME-only requirement or page navigation is needed for this reproduction. Exact installed source identity and real host acknowledgement latency were not instrumented; this is not full installed-package acceptance.

**Repair proposal, not implemented:** retain draft synchronization, stale-edit validation and send-admission safety, but present its transient status without changing composer/footer geometry. Preserve meaningful slow/error status and accessibility. Add the delayed-acknowledgement browser regression before product edits, then verify the repaired native Webview. Product changes require a separately confirmed repair scope; do not disable synchronization to hide the symptom.

## Repair approval and pre-code contract

On October 4, 2026 the maintainer explicitly requested fixing this layout issue. Approved scope: a stable footer status slot; preserve the existing localized visible `role=status` feedback, draft/host protocol and send gating. Decision none: presentation-only correction within REQ-004 and the existing Webview owner. This is bounded maintenance, not WI-091 implementation or a second Build WI. No commit or dependency change is authorized.

Before product edits, browser E2E failure modes are: status insertion/removal moves textarea/composer/conversation; a slow acknowledgement loses feedback; Send enables while acknowledgement is pending; drafts or focus are lost; wrapping text falsely triggers the stability assertion; narrow/short viewports clip status or controls; theme/language changes affect slot height; model popovers overlap or become unreachable. The standalone regression owns Vite/browser resources and synthetic gated acknowledgements, writes before/during/after screenshots plus JSON, and uses no user state or model API. It is explicitly run outside `npm test`, following the existing browser-spike convention, not a new automatic test tier.

## Maintainer revision before the final repair

On October 4, 2026 the maintainer rejected synchronization captions at **all** times, not merely during fast typing. Input is a prompt, not a user-facing draft-saving workflow. This supersedes the reserved-slot proposal and its requirement for visible synchronization feedback; no slow-ACK timer or invented save-failure message is authorized. Internal acknowledgement and send admission remain unchanged. Pre-code failure modes: any caption or screen-reader synchronization announcement remains; a blank reserved slot remains; pending/settled geometry changes; input/focus is lost; Send becomes enabled before acknowledgement; narrow/short layouts or model popovers break. The updated E2E was run before this revision's product change and failed: `Internal input synchronization must never render a caption: 1 !== 0`.

## Final implementation and verification

The final product change removes the conditional synchronization paragraph, its CSS and both UI dictionary entries. Footer padding returns to its original compact value; no reserved slot, timer, hidden announcement or replacement save message is introduced. Internal client/host acknowledgement and send admission are unchanged. The superseded slot implementation passed its own earlier checks but is not the delivered behavior.

- Updated standalone browser E2E: red before removal; **24 cases pass** after removal (280/320/400 widths, EN/ZH, dark/light/high-contrast, 720/480 heights, short/long input and model popover). Gated pending acknowledgement produces no synchronization DOM/text; textarea identity, focus, content and region geometry stay stable. Artifacts: `out/work/composer-no-status-before/` and `out/work/composer-no-status-after/` (JSON and screenshots). Use `PI_COMPOSER_PLAYWRIGHT` for the locally available Playwright entry and `PI_COMPOSER_OUTPUT` to select output, then run `node scripts/spikes/composer-layout-browser.mjs`; no dependency was added.
- The original 60 ms ACK/95 ms typing loop was rerun after the final repair: zero jumps, one textarea node, no submission; detector control passes.
- `npm run compile`, `npm run lint`, and `npm test` pass; **1320/1320** existing tests pass, no new unit tests. Existing large-bundle build warning remains. An intermediate lint run identified unused destructuring after paragraph removal; it was corrected before the passing run.
- Native smoke limitation: an isolated no-folder development process was launched with its own profile/home and no model calls, but the UI controller bound to the existing daily VS Code process and did not expose the isolated window. The daily input was untouched, the Window menu was dismissed, and only the owned test process was terminated. This is **not** native/F5/installed acceptance; the supplied native video is pre-fix. Daily plugin installation remains unchanged.

No commit, dependency upgrade, unrelated WI-091 implementation, or daily-plugin overwrite was performed. Existing unrelated `.cursor/rules/repository.mdc` deletion and WI-091 records were preserved.

Final `package:vsix -- --out out/work/pi-vscode-composer-layout-fix.vsix` and `verify:webview` pass. `docs:verify` passes with zero errors and two existing draft-ADR warnings; bilingual checks have zero warnings/stale notices. `git diff --check` passes. The VSIX contains the final caption-free implementation, not the superseded slot.

## Authorized daily installation

On October 4, 2026 the maintainer explicitly requested installation of the latest repair package. `code --install-extension out/work/pi-vscode-composer-layout-fix.vsix --force` succeeded in the daily profile. Installed host JS, Webview JS and CSS match the final VSIX byte-for-byte; the installed CSS has no `candidate__sync`. Hash evidence is in `out/work/composer-no-status-after/installed-package.json`. This supersedes the earlier unchanged-installation checkpoint. No window reload was forced, to avoid disrupting unsaved input; reload and actual installed typing verification remain pending. Package version remains 0.0.1; file identity, not a version bump, establishes the repair content.
