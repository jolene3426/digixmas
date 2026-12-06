# DigiXmas — Permanent Global Design Source of Truth

**Version:** 1.2 · 2026-12-04
**Owner:** Creative Director / Co-Creator
**Scope:** All sender and receiver screens, all UI PRs, EN and Traditional Chinese (TC).
**Status:** Global principles approved in three clarification rounds; implementation and open verification items are identified below. This document supersedes the narrower S06-1/S07 `DESIGN-SOURCE-OF-TRUTH.md` as the master design register. It is not permission to refactor unrelated screens or alter shared product requirements.

## 1. Permanent instruction to Codex — read before every UI task

Read this document before editing any DigiXmas UI. Inherit the existing approved shared components and responsive foundation. Use the supplied screen-specific HTML, screenshots and exported settings as the visual/composition reference, **not** as a replacement for production architecture or as fixed pixel coordinates. Preserve dynamic sizing, safe areas, real functionality, navigation and data. Do not simplify, duplicate or independently redesign global components. Do not import review controls, simulated browser chrome, fake data, prototype routes or simulated success into production.

Before editing, identify the relevant shared components and screen reference; compare them against this specification. Flag discrepancies explicitly, including the affected file/component, conflicting sources, intended rule, proposed resolution and scope. If the rule here clearly resolves a conflict, implement only the authorized correction and report it. If the conflict is ambiguous or changes approved creative direction, shared product scope or technical feasibility, request a decision rather than silently choosing. Do not reopen approved screens merely to make them resemble a new prototype. Record unrelated differences in the Final UI Consistency PR tracker for the consolidated pass.

## 2. Authority and reference register

Authority is domain-specific, not simply whichever file is newest.

| Source | Governs | Verification status |
|---|---|---|
| This master document + subsequent explicitly approved creative decisions | Global design rules, intentional overrides, inheritance and conflict handling | Consolidated from supplied S01–S05 summary and S06-1/S07 decisions |
| Final UI Consistency PR tracker | Approved corrections and deferred consistency work | Named by user; full current tracker not independently inspected |
| `references/PR5_S05_Final_Approved_Copy.zip` (original upload, unchanged) | Approved component geometry, SVG stitching, controls, Back navigation, artwork/interaction reference | Actual ZIP inspected; historical rules in it must not override newer explicit approvals |
| DigiXmas Core UI Design System | Global colors, typography and component styling | Supplied summary; full original document not independently inspected |
| Approved responsive foundation — PR #6 | Production viewport, scaling, safe areas, overflow | Supplied summary; PR code not audited in this consolidation |
| DigiXmas PRD + integrated production architecture | Product behavior, data, navigation, technical constraints | Named authority; current PRD and production code not audited |
| Bilingual Copy Master | Approved EN/TC copy, with later explicitly approved screen corrections | Named authority; full master not audited |
| Asset List / Asset Library | Original illustrations, approved exports, production status | Named authority; full library not audited |
| Latest approved screen-specific package/screenshots/settings | Screen composition, content grouping, screen-specific approved overrides | S06-1/S07 V2 and S05 inspected; earlier packages not independently reopened |

**Conflict policy:** Explicitly approved later creative rules override older design settings in their stated scope. The PRD and production architecture govern functional requirements, not arbitrary visual redesign. Existing shared components and approved S05 source establish exact inherited geometry and behavior where this document does not override them. Screen references specify visual intent and explicitly approved screen exceptions; they cannot silently change global components. A screenshot is not an absolute layout specification. For unresolved conflicts between these authorities, report them and obtain the relevant Creative Director / Technical Director decision.

### Screen reference register

| Implementation group | Reference | Scope |
|---|---|---|
| PR 1 | `DigiXmas_S01-S03_Final(1).zip` | S01–S02 |
| PR 2 | Same package, final merged settings + approved account footer | S03 |
| PR 3 | `DigiXmas_S04-S06_V15(1).zip` | S04 Workshop |
| PR 4 | Same V15 package | Photo, Letter, Trinket editors |
| PR 5 | `PR5_S05_Final_Approved_Copy.zip` | S05 Arrange Gifts |
| S06 | `DigiXmas_S06_Final_Export.html` plus approved screenshots | Calendar and Christmas Tree preview, unlocked for implementation |
| S06-1/S07 | `screen-handoff/DigiXmas_S06-1_S07_Optical_Final_v2.html` (original V2 handoff, unchanged) | Wrap confirmation; Share and optional inline feedback |
| Receiver | Subsequent approved screen references | Do not infer unapproved receiver compositions from sender prototypes |

Use actual approved screenshots and final settings accompanying each package. Older iterations are superseded where a later approval exists. PR grouping is the supplied project register; confirm actual target branches with implementation owner.

## 3. Visual identity and tokens

Cocoa Toyshop: warm, whimsical, nostalgic, sweet, handmade and deliberately imperfect crayon/storybook illustration. Hybrid UI: structured color blocking and selective handmade details; decorative framing is a signature, patterns are not mandatory everywhere. Preserve legibility and usability.

| Token | Value / rule |
|---|---|
| Page ivory | `#F8F6F1` |
| Decorative outer frame cream | `#F6EED3` |
| Main cocoa text / default primary fill | `#63391F` |
| Cherry red | `#A12F2B`; accent, standard outlined secondary text/border, explicitly approved wrap CTA |
| Dusty blue | `#8EADC3` |
| Marigold / selection | `#DDB45B` |
| Chestnut | `#986044`; existing approved component-specific outline where applicable, not a replacement for global cocoa |
| Primary text / stitches | `#F8F6F1` |

Texture is the default background treatment; use plain ivory in explicitly approved functional sections. Cocoa is the default primary CTA; cherry red is reserved for explicitly approved emphasis. No new color tokens without approval. Do not globally change all CTAs to cherry red. Preserve original wallpaper, decorative frame and illustrations. Use plain ivory where approved for functional focus (S07 feedback); no added blue or cream celebration color block was approved.

## 4. Typography, copy and optical alignment

| Role | Font |
|---|---|
| EN display title | Comic CAT |
| EN body, labels and functional UI | Manrope |
| TC display title | LXGW Marker Gothic (existing `public/fonts/LXGWMarkerGothic.woff2`) |
| TC body | Huninn (current working body assignment; verify against approved integrated font setup) |

Use the actual project font assets and verified font-family mapping. Do not silently accept fallback rendering as approved typography. Reuse the existing Workshop Marker declaration and its bundled LXGW Marker Gothic asset for TC display headings. Verify production mapping and glyph coverage. Fonts are not distributed with this master file or the V2 handoff. Review-only font pickers do not belong in product UI.

- Display headings are playful; explanatory copy is plain, concise and functional; CTA labels describe the action. EN buttons sentence case (Comic CAT may visually render capitals in headings). Do not globally uppercase stored copy.
- Translate intent naturally, not word-for-word. Use approved bilingual strings. Avoid repeated words or punctuation. Exclamation marks are reserved for emotional emphasis; no unnecessary trailing periods in subtitles.
- Use a shared typography scale with named display variants (standard page, modal, celebration, section heading). Reuse the established variant on equivalent screens; the reference sizes below establish starting mappings, not permission to invent new sizes or globally resize approved screens. Exact shared token mappings must be verified against approved components before implementation.
- Group title and subtitle closely; give more space between information and action groups. Preserve screen-specific size differences. S05 exported settings use title 32, subtitle 15, modal title 28 as reference values, not universal hardcoded scales. S06-1 modal title increased to 30; S07 celebration title 40; feedback display heading 24; subtitle 15, line-height 1.4, title/subtitle gap 4px in final review. These are screen reference values, responsive to available space, not a reason to resize earlier approved screens.
- Intentional line breaks may be used in approved compositions; allow natural reflow on narrower screens and longer TC strings. Avoid clipped text and forced line widths.
- **Optical centering is locked:** where visual mass differs from geometric width (leading icons, punctuation, asymmetric glyphs), center the perceived label/heading on the intended content axis. Centered Back labels use equal leading/trailing tracks (18px chevron and equivalent invisible trailing space, 5px gap each); text midpoint aligns with the modal/content midpoint. Do not use arbitrary pixel nudges or center the combined icon/text bounding box instead. Keep left-aligned Back navigation left-aligned. Use punctuation hanging or an equivalent robust approach when needed, with no clipping, accessible text intact and responsive wrap. Verify both EN and TC using loaded fonts.

## 5. Shared button and navigation system

Use existing shared components and actual S05 SVG decoration (`style.css`, `app.js` / `decorateButtons`, scoped `s05.css`, `review.css`). Do not recreate with approximated CSS dashed pill borders or duplicate stitch layers.

### Page-template consistency and width

Three button tiers (primary, secondary, utility) plus a separate Back navigation component are locked. Equivalent actions on similar screens must use the same placement, width, height and proportions. In particular, progression/Next actions and the Photo, Letter and Trinket editor primary actions inherit their approved template dimensions and anchor. Full content width is not mandatory; do not independently size equivalent progression actions to each label. Standalone actions and modal confirmations may remain content-sized, with stable dimensions across success states. No new fixed percentage or universal progression width was approved; derive exact dimensions from the corresponding approved template and report conflicts. The Creative Director explicitly approved this width hierarchy on 2026-12-04: Next/sequential progression and editor Done actions use consistent dimensions within their equivalent templates; standalone Copy link, Send it, modal confirmations and utility actions are content-sized; Back navigation is optically centered where appropriate. Content-sized does not mean changing dimensions during interaction states. All widths remain bounded by the available viewport and retain usable touch targets.

### Primary CTA

- Default fill cocoa `#63391F`, ivory label and stitch, pill radius 999px, no solid outer border. S06-1 Confirm & wrap is the approved cherry-red override; S07 Copy link and Send it are cocoa.
- Standalone reference: 16px label, 48px minimum visible height, 12px vertical / 24px horizontal padding, content-sized unless approved composition calls for a wider CTA. Minimum accessible target 44×44 CSS px; preserve earlier screen-specific responsive sizing such as workshop row alignment. Do not stretch a button merely to fill a container.
- Stitch SVG inset 4px on every side; stroke 1.2px, dasharray `6 5`, rounded line caps, ivory; rounded rect radius `(rendered button height - 8)/2`, update on resize. One stitch layer only, no CSS dashed approximation. Preserve stitch in translated labels and state changes.
- Resting shadow `3px 4px 6px rgba(99,57,31,.25)`; pressed movement `translate(1px,2px)` with shadow `1px 2px 3px rgba(99,57,31,.18)`; 100ms transition. These actual S05 values supersede the earlier exploratory `0 3px 5px` shadow. Do not replace with generic scale-only or shadowless behavior. Honor reduced motion.
- Use approved focus-visible treatment (S05 shared primary uses 3px selection outline with 3px offset); do not remove accessible focus indications. Disabled/unavailable styling must be distinguishable from success.

### Other variants (do not collapse into one generic secondary style)

| Variant | Rule |
|---|---|
| Standard outlined secondary | Ivory fill, cherry-red text/outline, pill; approved S05 shared secondary has elevation and press behavior. Preserve existing component-specific rules unless explicitly overridden. |
| Lightweight flat secondary action | Where explicitly approved, solid outline, 13px label, 44px minimum touch target, approximately 18px side padding, no shadow; do not apply this override indiscriminately to all legacy outlined buttons. |
| Workshop utility | Approved S05 dashed outline rounded rectangle, 13px reference text, 44px minimum target, approximately 14px side padding, flat treatment for Shuffle and drag-to-delete. Preserve approved icons and actual drag semantics; delete drop zone is not necessarily a tap button. |
| Back navigation | Flat text + chevron, no fill/border/shadow; cocoa, 12px / 600, 18px chevron, 5px gap, 44px minimum target. Use optical centering for centered placement; keep top-left Back anchored as approved. |
| Language/sound | Existing round control component; separate from primary pill/flat navigation system. |

**Scope note:** S05 base CSS gives `button.secondary` and workshop pill actions a shadow; the S06-1/S07 review approved flat navigation and lightweight/utility treatments, not deletion of every pre-existing secondary shadow. Preserve the variants, and flag any ambiguous component mapping before global cleanup. The abandoned compact 32px outlined Back experiment is not approved; use the flat Back pattern.

### Success, failure and disabled states

- Show success only when the underlying operation actually succeeds. Label changes in place; preserve original color, stitch, size, alignment and shadow. Reserve enough width for default/success labels in both languages. Keep CTA placement stable; no extra Copy link confirmation line.
- Grey communicates unavailable/disabled, not successful completion. Keep success visually active even when duplicate submit is prevented; expose the correct semantic state and avoid implying a new action that cannot happen.
- Use the shared interaction system across screens, with only explicitly approved screen-specific animations. Reuse press/release interaction for actual activation. Prevent duplicate irreversible actions and submissions while pending. Use existing production errors/retry patterns; do not show success or celebration on failure.
- S07 note acknowledgement is an intentional exception to no extra success text: small centered Thank you! beneath the button, only after success.

## 6. Global controls, forms and modals

### Language and sound

**Language toggle — sender and receiver.** Use the same circular control in both languages. In English, display CN with cocoa fill and ivory text. In Traditional Chinese, display EN with ivory fill and cocoa text. The label shows the destination language. Use Manrope at the approved bold weight, one thin cocoa border, the existing shadow and identical geometry and position across both states. Keep a separate keyboard-only focus indicator. Preserve the language preference across navigation.

**Sound control.** Preserve the original approved icons, on/off state, geometry, warm shadow, safe-area anchors and keyboard focus. The broader sender and receiver sound-control consistency pass remains deferred to the Final UI Consistency PR.

### Fields

Reuse approved existing field components and apply the following reference hierarchy to new forms: label 13px/600 cocoa, left aligned; 3px label-to-field gap, 12px between groups, minimum input height 44px. Labels, input/select/textarea outer edges align on a common axis; use consistent inner text inset, borders, radius and focus treatment from approved editor components. No accidental native sizing differences. Use box-sizing border-box, responsive widths and visible focus; do not clip labels or keyboard input. Required indicators consistent. Preserve screen-specific editor fields; apply unrelated corrections via consistency PR rather than changing old screens in new work.

### Modals

Use standard cocoa-brown border, ivory surface, existing approved radius and close component. Close X is transparent with no unexpected red fill; accessible touch area. Overlay for S06-1 `#392014` at 45%. Information group and action group distinct. Fit visible viewport and keyboard; allow internal overflow if needed for access. Preserve escape/close/back behavior from product requirements; no accidental commit on dismiss. S06-1 normally no scrolling, but do not clip essential actions under constrained height or accessibility settings.

## 7. Responsive composition, assets and browser integration

- Phone-only/mobile-first. Reference iPhone 15 Pro logical screen is 393×852 CSS px. Screenshot with browser bars approximates 393×696 usable content; these are review fixtures only. Neither is a hardcoded production container size. Browser controls, orientation, keyboard and safe areas change available viewport.
- Use a shared spacing scale inherited from approved components, with bounded responsive adjustments and explicitly approved exceptions. Preserve component dimensions, typography and touch targets; adjust spacing and decorative artwork proportionally within limits first. If content still cannot fit comfortably, permit necessary internal scrolling instead of shrinking text or controls. Do not uniformly scale the whole interface.
- Inherit integrated PR #6 responsive foundation; use actual available dynamic viewport and safe-area handling. Preserve proportional composition, bounded responsive spacing, readable text and touch targets across smaller/taller phones. Avoid unbounded spacers, absolute screen-coordinate anchoring and forcing a heading to a predetermined fold position.
- Outer decorative frame flush to all four available viewport edges. Extend background into extra available space without enlarging, stretching or unnecessarily repositioning approved content. Browser tint matching outer frame where supported is pending refinement; OS/browser chrome is not app-controlled everywhere. Black simulated bars are review-only and must not ship.
- Decorative artwork anchored relative to edges, retaining intentional cropping; edge-anchored assets stay attached to their approved viewport edges across sizes. Decorative artwork must sit behind text and interactive elements if they overlap; never obscure legibility, focus or hit areas. Intentional functional artwork interactions and explicitly approved foreground animations remain distinct exceptions. Check actual visible alpha bounds and contrast even when artwork is behind content. Size according to visible alpha bounds rather than transparent PNG canvas; account for rotation and overlap. Preserve aspect ratios, original artwork and alpha. Do not stretch illustrations. Use original assets from library; do not invent replacements. Keep review sliders/settings as reference metadata only.
- Avoid unnecessary page scrolling. Preserve existing approved non-scrolling screens and necessary internal scrolling in editors/modals/accessibility cases. S07 is the intentional scrollable sender-page exception in this review: stationary frame/global controls, internally scrolling content, primary share action first, optional feedback below. Never expand the phone preview to fit scroll content. Do not prevent access on constrained devices merely to keep a screen fixed.
- QA reference modes: 393×696 Safari content, 393×852 full logical screen, 375×667 compact, 430×932 large; also test actual mobile Safari expanded/collapsed chrome, keyboard, long TC strings and text scaling. The exact visual fold varies by device.

### Tree ornament sizing and style

Use the approved S06 Christmas Tree as the shared visual reference for every hung-gift display. Give photos, letters, snow globes, teddy bears and gingerbread their type- and variant-specific scale from the artwork’s visible alpha bounds. Ignore transparent PNG padding. Gingerbread establishes the visible footprint baseline. The approved optical adjustment shares the visible-height difference between the reference letter and gingerbread: letters come down, and the other ornaments come up. Use the integrated S06 calculation as the reference so a given gift displays consistently wherever it is hung on the tree. Preserve its original illustration, aspect ratio, approved center and rotation.

Scale the tree and ornaments together across viewports. Keep the approved tree size, artwork layering and clear spacing around the rotated illustrations. Verify with mixed gifts and repeated types. Reuse the approved S06 styling and sizing for subsequent sender and receiver tree work within its authorized scope.

## 8. Approved S06-1/S07 screen-specific rules

These are local composition and copy decisions, not global defaults. Use V2 final HTML and README for visuals; use master rules above for inherited components. S06 Preview follows the separately approved final export and screenshots. Real wrap/share/feedback behavior is governed by PRD and production APIs, not prototype simulation.

### S06-1 — Wrap confirmation

| Element | EN | TC |
|---|---|---|
| Title | Ready to wrap? | 準備好了嗎？ |
| Subtitle | Once your calendar is wrapped, / you can’t make any changes | 打包好就不能修改囉～ |
| Primary | Confirm & wrap | 確認打包 |
| Back | One last look | 我再看一下 |

Slash denotes intentional EN reference line break, not literal text. Cherry-red stitched primary with shared shadow/press, flat optically centered Back, standard brown modal border and dimming. Wrap is irreversible; closing/Back returns to preview without committing. Trigger foreground holiday burst only after actual wrapping succeeds, from center of confirmation button; quick outward burst then transition to S07 (~900ms approved placeholder reference), no burst on modal open. Red/marigold/blue snowflakes, ribbons, stars and paper bits. Prevent duplicate wrap, honor reduced motion, show error/retry on failure. Custom hand-drawn particles parked; experimental gravity/jitter version rejected, not part of final handoff.

### S07 — Share first; optional feedback below

| Element | EN | TC |
|---|---|---|
| Title | Sweeet! | 驚喜完成囉！ |
| Subtitle | Your surprise is ready to share | 快去分享吧 |
| Link label | Recipient link | 收件人連結 |
| Copy button | Copy link | 複製連結 |
| Copy success | Link copied! | 已複製！ |
| Back | Back to my workshop | 回到我的工作坊 |
| Feedback heading | Leave us a note | 留言給開發者 |
| Feedback subtitle | A suggestion or just a hello | 你覺得這個 project 怎麼樣？ |
| Name | Name * | 名字 * |
| Role | I am… * | 你是… * |
| Role options | Gift maker / Gift receiver / Both | 做禮物的 / 收禮物的 / 兩個都有 |
| Note | Note * | 留言 * |
| Submit | Send it | 送出 |
| Success | Note sent! | 送出囉！ |
| Acknowledgement | Thank you! | 謝謝你！ |

Keep existing TC feedback heading/subtitle rather than translating the new EN heading; verify exact retained strings against final HTML/copy master. English role remains I am… (do not apply rejected How did you use DigiXmas? to English). All three fields required **only if submitting optional feedback**; role must be deliberately selected, no silent default. Do not gate sharing or Back on feedback. Inline form, not popup. Keep optional form below primary sharing, no standalone thank-you on initial page.

Composition: signature texture in share section, plain ivory feedback section, divider, centered feedback display title/subtitle; left-aligned common field edges. Share field group narrower than full content (85% reference with compact fallback). Cocoa Copy link centered as visual anchor around midpoint of usable Safari reference, natural content-based width stable across success. Flat Back text centered optically beneath it. Reduced gap from Back to divider (one-third reduction from previous review), with bounded responsive spacing. Feedback heading may peek near bottom; do not force it to the fold with a large spacer. S07 scrolls internally. Keep exact approved reference composition where compatible with dynamic viewport rules.

Copy success only after actual clipboard success. Keep brown success button; no additional status text below. Note success keeps brown button and small acknowledgement below, using S05 Christmas Day label typography as reference (verify actual effective style from `s05.css`, not generic caption). Prevent duplicates, allow appropriate new-note flow if supported by product behavior. Handle error/retry and keyboard using existing architecture. Prototype sample URL, wrap, sound, workshop navigation and feedback backend are simulations; never ship them.

## 9. Implementation and QA gate

Before edits: identify authoritative files, approved screen exceptions, target branch/PR, existing shared components and potential discrepancies. Reuse components, tokens and responsive utilities. Keep unrelated screens untouched; consolidate historical small fixes in Final UI Consistency PR. Do not make production screens depend on obsolete prototypes or review-only routes.

Before requesting review, test both languages and actual loaded fonts; inspect SVG stitch geometry at multiple widths and in resting/pressed/success/disabled states; compare controls and shadows against S05; verify optical label midpoint for both centered Back controls, and punctuation-heavy headings; verify label/input alignment, focus, touch targets and keyboard access; verify compact/tall/browser viewport behavior and S07 internal scroll; confirm artwork alpha bounds/cropping; check real backend/clipboard success, errors, pending/duplicate protection and reduced motion. Compare screenshots to approved reference for intent and hierarchy, not pixel equality across different viewports. Report what was actually tested, which tests were simulated and what remains unverified.

### Mandatory overlap audit

For every changed screen, inspect all visible elements and hit areas at compact, reference and tall viewport sizes, in EN and TC, including modal, keyboard, scrolling and relevant interaction states. Check text/text, text/control, control/control, artwork/content, frame/content, global controls and clipping/overflow. Distinguish intentional decorative overlap (behind content and legible) from unintended collisions. Check rotated artwork and actual visible alpha bounds, not only rectangular image boxes. Flag every unintended overlap with screen, viewport, language/state, affected elements, screenshot or measured evidence where available, severity and proposed adjustment. Adjust spacing and artwork first within approved bounds; keep edge anchors, type scale and touch targets. Fix in-scope issues when the master clearly authorizes the correction; flag out-of-scope issues for the consistency PR and seek approval for design exceptions. Do not mark an unresolved blocking overlap as passed. Do not claim a viewport or state was tested if it was not.

### Required discrepancy report in every UI handoff

| Component / file | Expected rule + source | Actual behavior / conflict | Resolution / scope | Status |
|---|---|---|---|---|
| Example: shared primary CTA | Section 5 + S05 SVG | CSS dashed border replaced SVG | Reuse shared SVG component in authorized scope | Fixed / pending review |

If no conflicts found, say what was compared and report none found. For out-of-scope discrepancies, log in Final UI Consistency PR tracker; do not silently modify. For unresolved conflicts, obtain explicit approval. Separate confirmed decisions, proposed changes, parked items and implementation verification. Update this master only after explicit approval of a new global rule; screen-specific exceptions belong in screen references or Section 8, not new universal defaults.

## 10. Known discrepancies / outstanding verification at consolidation

- S05 `design.js` contains historical blue primary and 18px subtitle settings; approved effective core CSS uses cocoa primary and saved review settings use 15px subtitle. Do not treat old `design.js` defaults as the latest visual rules. Blue is not the global primary.
- S05 base CSS has a generic scale/no-shadow pressing rule and shared component-specific translate/shadow rules; use the latter for the approved primary/control variants. Do not remove all secondary shadows indiscriminately (see Section 5).
- LXGW Marker Gothic is the approved TC display font. Audit earlier screens for consistent application in the Final UI Consistency PR. Local preview font loading is not proof of deployed font loading.
- S06-1/S07 V2 HTML includes older CSS declarations beneath later overrides. Inspect effective styles; do not transplant layered prototype CSS wholesale. Verify centered Back alignment with loaded fonts in both languages; final optical correction is approved in intent, visual QA remains.
- Safari browser tint/background integration is pending. Actual Safari, backend success/failure and clipboard operation need production QA. The V2 handoff reports Chromium/simulated interaction tests; this consolidation did not rerun them.
- Full Final UI Consistency PR tracker, PRD, bilingual copy master, original Core UI Design System, PR #6 implementation and S01–S04 packages were not independently audited in this consolidation. Their supplied reference register and rules are preserved; reconcile any additional approved detail without silently overriding it. This master is a foundational specification, not a claim that every production component has already passed QA.
- Custom illustrated confetti remains parked. Receiver-specific creative review remains separate.

### Parked — future CTA color exploration (not authorized for implementation)

Explore dark cocoa for main journey progression and a lighter brown for editing/adjustment completion (e.g., Done) during the Final UI Consistency PR. Preserve existing approved colors now, including cherry red for Confirm & wrap and cocoa for Copy link / Send it. No light-brown token or new color assignment is approved. Evaluate the full sender journey and text contrast before requesting approval.

## 11. Change control

### 2026-12-04 — single-outline language and sound controls

Confirmed the Creative Director’s original single-border reference (`my version.png`) as the global standard. Sender and receiver rollout and verification remain deferred to the Final UI Consistency PR.

### 2026-12-04 — TC title font correction

The Creative Director confirmed LXGW Marker Gothic for all TC display titles. Reuse the bundled WOFF2 and its existing font declaration. Existing approved body typography is unchanged.

### 2026-12-04 — final width approval and parked color exploration (v1.2)

Confirmed role/template-based button widths, including consistent editor Done sizing. Light/dark brown action hierarchy is parked; existing approved colors remain in effect. This export consolidates the latest screen handoff without revising its HTML.

### 2026-12-04 — clarification rounds (v1.1)

Creative Director confirmed: three button tiers plus separate Back; named typography variants; bounded responsive spacing/artwork with preserved component dimensions; artwork behind text when overlapping and edge anchors retained; cocoa default/red approved emphasis; texture default/plain ivory selected functional sections; shared spacing scale; equivalent action placement and dimensions across similar templates; shared interactions with approved exceptions; necessary internal overflow rather than shrinking readable text or touch targets; master precedence, discrepancy reporting, approval for exceptions and mandatory overlap checks. Exact progression width and numeric spacing-token mapping remain inherited, not newly specified.


One canonical master in the repository (recommended root path `DIGIXMAS-DESIGN-SYSTEM.md`); link to it from existing Codex/agent instructions and every UI task. Do not keep competing master copies. Individual screen handoffs remain separate. The Creative Director approves design changes; Technical Director owns architecture and feasibility; shared scope decisions remain shared. Record date, change, scope, approval and superseded rule for later revisions. No repository write is authorized by this document alone.

**Consolidation sources actually inspected:** user-supplied S01–S05 summary; current S06-1/S07 conversation approvals; `PR5_S05_Final_Approved_Copy(1).zip` (style.css, s05.css, review.css, app.js, design.js, review-settings.json, README); `DigiXmas_S06-1_S07_Source_of_Truth_Handoff_v2.zip` (master excerpt, README, reference file list); `DigiXmas_S06-1_S07_Optical_Final_v2.html` (relevant CSS/copy). No production repository changes made.
