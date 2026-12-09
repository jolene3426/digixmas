# DigiXmas UI PR — QA checklist

Use alongside `DIGIXMAS-DESIGN-SYSTEM.md` (canonical). This checklist does not introduce new design rules.

- [ ] Read master, approved screen reference, relevant shared components and PRD requirements.
- [ ] Identify discrepancies and approved exceptions before editing; preserve scope.
- [ ] Confirm correct fonts in EN/TC, named display variants, copy, optical centering and grouping.
- [ ] Compare button tiers, actual SVG stitches, shadows, press/focus/disabled/success states and equivalent template placement/size.
- [ ] Verify Next/Done widths and anchors against equivalent approved templates; standalone/utility CTAs are content-sized, success states stable, and parked color experiments absent.
- [ ] Compare language/sound controls, form edges/labels, modal surfaces and touch targets.
- [ ] Test 375×667, 393×696, 393×852 and 430×932 reference viewports, both languages; actual mobile browser chrome and keyboard where available.
- [ ] Audit all overlaps: text, controls, hit areas, artwork, global controls, frame, clipping, scrolling; check relevant interaction states and visible alpha bounds.
- [ ] Preserve edge anchoring, artwork proportions, background extension and decorative artwork behind content; check contrast.
- [ ] Adjust spacing/artwork first; necessary internal scroll rather than shrink text/touch targets.
- [ ] Test real operation success/error/pending, duplicate protection, reduced motion and navigation where applicable.
- [ ] Report test evidence, untested states and all unintended overlaps/discrepancies; do not pass unresolved blockers.

| Screen / viewport / language / state | Expected rule | Issue and evidence | Proposed adjustment | Scope / status |
|---|---|---|---|---|
| | | | | |

## S06-1 and S07 audit record · 2026-12-04

- [x] Compared the master, final V2 HTML, and the actual S05 SVG/button source.
- [x] Audited scope, component mappings, typography declarations, bilingual strings, optical Back tracks and CTA states in source.
- [x] Verified in mounted tests that the single SVG rect uses equal measured radii at 48px and 64px button heights, and that a wrap failure emits one alert. Tested cancel, retry, both languages, reduced-motion success and clipboard success/failure with simulated operations.
- [x] Checked production build, TypeScript, and lint with reminder email disabled. No lint errors and 16 existing warnings.
- [ ] Browser verification at 375×667, 393×696, 393×852 and 430×932 in EN and TC, including rendered fonts, optical alignment, stitch appearance and hit area/overlap measurements. The browser connection timed out.
- [ ] Verify actual mobile Safari, expanded and collapsed browser chrome, keyboard and internal scrolling.
- [ ] Verify real isolated backend and clipboard behavior. S07 feedback still requires an approved production persistence endpoint.
- [ ] Creative review gate. Browser QA is outstanding.

| Screen / viewport / language / state | Expected rule | Issue and evidence | Proposed adjustment | Scope / status |
|---|---|---|---|---|
| Wrap and Share / all / both / primary | One 4px-inset SVG and equal radii computed from height per S05 | Percentage radii resolved independently and the inherited 5px inset could win the cascade | Measure the actual button, assign equal numeric radii, and scope the SVG inset to these buttons | Fixed in source; resize assertions passed |
| Wrap / all / both / close and content | Standard cocoa X, 44px hit area, compact ivory modal and distinct info/action grouping | Shared editor CSS supplied a 32px X in a full row and editor spacing | Keep GiftDialog and apply final Wrap geometry and safe-area bounds | Source matched; browser check pending |
| Wrap and Share / all / both / return | 18px chevron and trailing spacer, 5px gaps, centered label | Implicit empty grid track; text reflow unspecified | Use explicit S05/V2 tracks and center wrapping text | Fixed in source; browser check pending |
| Wrap / all / both / failed submit | One bilingual alert on the active surface | Shared error string rendered in parked Preview and Wrap; raw exception could be Chinese in English UI | Keep Wrap errors separate and translate by error code | Mounted test verified one alert |

## S06 and integrated PR 5 review · 2026-12-04

- [x] Compared the canonical master, S06 final export, screenshots, shared frame and artwork sizing, and existing S05, Wrap and Share entry points.
- [x] Reused the original exported house, seven open-drawer PNGs, and default tree artwork. Imported no sample gift assets or simulated browser chrome into production.
- [x] Ran both builds, standalone typecheck, lint (16 existing warnings), and five production regression checks with reminder emails disabled.
- [x] Mounted EN/CN checks covered seven ordered gifts, reorder and retained data, drawer open/close, switch to the tree, required name and return paths, wrap/confetti, clipboard, feedback simulation, and return to the integrated workshop. The submission, clipboard, and feedback checks use simulated operations.
- [ ] Capture and compare rendered screenshots, loaded fonts, alignment, focus, and overlaps at 375×667, 393×696, 393×852 and 430×932 in both languages. Browser connection timed out.
- [ ] Verify physical mobile Safari chrome, keyboard, and actual CTA and drawer targets.
- [ ] Verify isolated backend/clipboard and production feedback once its endpoint is approved. Global control styling remains in the Final UI Consistency PR.

| Screen / viewport / language / state | Expected rule | Issue and evidence | Proposed adjustment | Scope / status |
|---|---|---|---|---|
| S06 / reference / EN / title | Canonical EN display typography uses Comic CAT | The screenshot shows a body-style title | Use the canonical Comic CAT title while preserving the screenshot's placement and hierarchy | Implemented; rendered comparison pending |
| S06 / reference / both / CTA | Reuse the progression button system and preserve approved screen composition | S06 export aligns the CTA with its recipient field, while S05 aligns its CTA with the wider date board | Reuse StitchedButton and S06's field-aligned width. Leave S05 intact | Source reviewed; visual check pending |

## Required shared UI browser regression

- [ ] Run `npm run build` and `npm run test:ui` before requesting creative review. Install the pinned Chromium with `npx playwright-core install chromium`, or set `UI_CHROMIUM_EXECUTABLE` to a local Chrome executable. Use `UI_SCREENSHOTS` to retain the rendered EN/TC evidence. The suite starts its own loopback server with no production credentials and reminders disabled.
- [ ] Report the computed and screenshot results for shared Google typography, language/sound controls, pointer/touch presses, keyboard focus, modal autofocus/restoration and repeat navigation. Extend assertions when shared interaction rules change. The browser check runs in PR CI and supplements the v3.0 manual and real-device matrix.
