<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Mandatory design reference

Before every UI task, read the root `DIGIXMAS-DESIGN-SYSTEM.md`. It is the single canonical global creative specification (v3.0, approved for local adoption on 2026-12-07). Follow its authority hierarchy, approved responsive foundation and shared components. Screen HTML, screenshots and exported settings are visual references; do not copy fixed preview dimensions, review-only controls or simulated behavior into production. Preserve dynamic sizing, edge anchors, typography, touch targets, artwork layering and existing functionality. Equivalent page templates must share action placement and dimensions.

Before editing, compare the relevant existing components and screen reference with the master. Report discrepancies; honor the master for global styling, and seek explicit approval for ambiguous conflicts or exceptions. Never silently redesign inherited components. Keep changes in authorized scope.

Before requesting review, execute the master QA gate, including the mandatory overlap audit in both languages and multiple viewport sizes and states. Flag all unintended overlaps and clipping, even out of scope; report evidence, proposed adjustment and status. Record unrelated issues in the Final UI Consistency PR tracker. Report untested states honestly. Do not mark unresolved blocking issues as passed.

Preserve existing approved CTA colors; the proposed light/dark brown hierarchy is parked. Derive progression and editor Done button widths from approved equivalent templates; standalone and utility actions are content-sized with stable interaction states. No new universal width or color token is authorized.

Use the root `DIGIXMAS-UI-QA-CHECKLIST.md` for every UI PR. The shared browser regression gate in that checklist is mandatory before creative review. Run it for every UI change and report its result with the visual evidence. Keep or extend the automated coverage when shared typography, input modality, controls or dialogs change.
