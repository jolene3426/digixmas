# DigiXmas — Global Design System

**Version 3.0 · 2026-12-07 · Permanent creative requirements · For review**  
**Creative Director & Co-Creator:** Melody  
**Technical Director & Co-Creator:** Jolene  
**Scope:** All sender, receiver, promotional and future product UI in English and Traditional Chinese.

This master defines mandatory design standards, prohibitions and acceptance criteria. It is not a launch task list, an implementation authorization or a claim that production complies. It supersedes v2.1 as a proposed restructuring of the same approved requirements, subject to Melody's review. Temporary fixes belong to the existing Final UI Consistency PR tracker; local composition, copy, animation and navigation exceptions belong to approved screen handoffs. Do not infer global rules from a local prototype.

**Normative language:** MUST = required; MUST NOT = prohibited; VERIFY = evidence required before creative review. A stated reference dimension or template-specific value is not a universal token. Explicit approved local exceptions take precedence only within their stated scope.

## 1. Authority and implementation contract

### MUST DO

- Melody owns art direction, visual identity, creative UX/UI, copy approval and final creative approval. Jolene owns engineering, architecture, functional implementation and feasibility. Shared product decisions require shared agreement.
- Read this master, the relevant latest approved screen reference, current PRD/functional requirements and existing production components before editing. Read the Final UI Consistency PR tracker for any later approved correction.
- This master governs global visuals; the latest explicitly approved screen handoff governs local composition, copy and intentional exceptions; the PRD and integrated backend govern behavior, data, authorization and navigation. A later explicit creative approval supersedes older styling within its stated scope.
- Reuse existing production tokens, components, font loaders, assets, responsive utilities, interaction handlers and localization. Do not introduce a parallel design system or transplant prototype CSS wholesale. Check effective styles, not just declarations: older HTML exports may contain layered overrides and obsolete defaults.
- Reference HTML is a composition and interaction illustration, not production architecture. Never ship preview selectors, fake data, simulated authentication or success, artificial browser chrome or review routes.
- If sources conflict, identify the component/file, expected rule, actual behavior and proposed resolution. Resolve clearly authorized in-scope corrections; flag ambiguous decisions for Melody/Jolene. Log unrelated visual defects for the Final UI Consistency PR. Do not silently redesign other screens.
- Follow the agreed repository and approval workflow: verify base/dependencies, preserve worktrees, implement approved scope, provide review evidence, obtain creative approval and coordinate submission/merge with Jolene.

### MUST NOT DO
- Do not silently redesign unrelated screens, invent parallel components, ship prototype-only UI, change backend behavior or merge without authorization.

### VERIFY
- Record the governing master version, approved local reference, applicable PRD requirements and any conflicts. Report missing references instead of guessing.

## 2. Visual identity, branding and color

### MUST DO

Warm, sentimental, playful, charming, nostalgic and handmade. Original crayon/storybook artwork is intentionally imperfect; functional UI is clean, structured, readable and restrained. A hybrid of simple color blocking and selected handmade details. Decoration supports hierarchy, never competes with tasks.

#### Color tokens

| Role | Value | Usage |
|---|---|---|
| Page ivory | `#F8F6F1` | Main surface, primary button text/stitches |
| Frame cream | `#F6EED3` | Existing decorative outer frame tone |
| Cocoa | `#63391F` | Main text, default primary CTA, outlines where approved |
| Cherry red | `#A12F2B` | Accent, approved outlined variant and explicitly approved CTA emphasis |
| Dusty blue | `#8EADC3` | Existing accent |
| Marigold | `#DDB45B` | Existing selection/accent |
| Chestnut | `#986044` | Existing component-specific outline where approved |

Always write **DigiXmas** (capital D and X, no spaces or hyphens) in user-facing EN and TC copy, emails, sharing, metadata, legal text and credits. Do not change technical identifiers, URLs, filenames or original logo artwork. Use the original logo wherever specified; a typed name is not a logo substitute.
- Default primary is cocoa; use cherry red or other colors only for their approved roles. Preserve lighter receiver styling. The illustration palette does not authorize recoloring original assets.

### MUST NOT DO
- Invent colors, gradients, glows, shadows, emphasis treatments or substitute logos. Do not use an existing accent token as permission to add unapproved emphasis.
- Do not use Digi Xmas, Digi-Xmas, Digixmas or other inconsistent spellings in user-facing text.

### VERIFY
- Compare actual rendered colors, original logo and spelling in both languages, including email, metadata, credits and shared output.

## 3. Typography, hierarchy and bilingual copy

### MUST DO

| Role | English | Traditional Chinese |
|---|---|---|
| Display headings / titles | Comic CAT | LXGW Marker Gothic（霞鶩漫黑） |
| Body, subtitle, helper, label, button | Manrope | Huninn |

JasonHandwriting is no longer approved. Reuse `LXGWMarkerGothic.woff2`; verify the actual asset and loader. Every English display-title role must map to the corresponding TC display-title role, including page, modal, gift reveal, celebration, error and conditional headings. Assign fonts by semantic role rather than translated string; preserve intentionally English-only titles and approved mixed-language runs. Use the actual project font files and production font-family/weight mappings. Do not merely declare font names and assume they work. Inspect network/font loading, computed styles and actual rendered faces after `document.fonts.ready`; check glyph coverage and intentional mixed-language runs. A fallback font is not an approved final rendering. Never replace missing typefaces with a similar-looking typeface without approval. Report missing assets before calling typography QA complete. Retain native Google sign-in component typography rather than forcing product display typography onto it. Approved local mixed-language font exceptions are retained.

#### Scale and spacing

| Role | Current reference |
|---|---|
| Standard page title | Existing named display variant; 32px reference on approved arrangement screens |
| Modal title | Existing named modal variant; 28–30px reference |
| Subtitle | 15px, reference line-height 1.4 |
| Helper / functional labels | 13px |
| Supporting copy / flat Back | 12px; Back reference weight 600 |
| Primary CTA | 16px |
| Secondary / utility CTA | 13px |
| Compact receiver CTA (both tiers) | 14px; see §6.9 |

Do not convert all headings to one size: celebration, workshop, modal, section and compact variants retain approved differences (e.g. 40px celebration, 24px feedback heading in earlier approved references). These title sizes are template references, not universal hardcoded dimensions. Use shared type tokens and actual approved components. Body weights and detailed spacing inherit from production rather than newly invented universal values.

- Title and subtitle are one information group: **4px title-to-subtitle gap** for standard adjacent title/subtitle pairs in the approved latest result/modal patterns. Apply consistently; do not let a generic flex gap or compact breakpoint override it. Where an approved screen intentionally separates them with artwork or specifies a different composition, retain that exception.
- Information/action groups have clearly more separation than related text. Use existing shared spacing tokens and approved per-template settings. No arbitrary giant spacers or invisible reserved illustration slots. Closely attach signatures to their messages; use the approved local spacing.
- EN copy uses sentence case, not globally uppercased stored strings. Use natural Traditional Chinese (Taiwan-style phrasing), not Simplified Chinese or literal translation. Keep approved wording, punctuation and intentional line breaks; allow sensible responsive reflow. Audit grammar, spelling, capitalization and punctuation in both languages; all English button labels use sentence case (e.g. Next: Arrange gifts). Use 工作坊 consistently, never 工作臺 or 工作台; Back to my workshop / 回到我的工作坊. No unnecessary trailing periods or Chinese full stops in subtitles and supporting instructions; preserve intentional questions, exclamations and tildes; explicit approved punctuation is retained. Exclamation marks support emotional emphasis. Use actual outlined heart ♡ where specified, not an emoji or literal less-than-three.
- Preserve user-facing naming and bilingual copy from the latest approved screen reference/copy master; no unsolicited rewrites. Keep semantic text accessible even when punctuation positioning is adjusted.

### MUST NOT DO
- Use JasonHandwriting, unapproved fallback typefaces, or body fonts for translated display headings. Do not flatten distinct title variants, force all caps, introduce unsolicited rewrites or use Simplified Chinese.
- Do not add blank lines or spacers just to equalize languages. Preserve approved expressive spelling and punctuation, including Sweeet! where specified.

### VERIFY
- After fonts load, inspect actual glyph faces and computed styles for every equivalent EN/TC title, modal, conditional and success/error state. Check optical balance, line breaks, grammar, spelling, terminology and sizing.

## 4. Optical alignment, spacing and responsive layout

### MUST DO

**Centered CSS boxes are not evidence of optical centering.** The perceived visual mass of the actual rendered text, artwork and CTA must align on the intended visual axis.

#### Horizontal

- Center visible titles, subtitles, signature and standalone CTA labels on the same intended content axis. Do not center an icon-plus-label bounding box at the expense of the visible label. Centered Back uses equal leading/trailing tracks (18px chevron, matching invisible trailing track, 5px gaps); preserve intentionally left-aligned Back.
- Evaluate Chinese full-width punctuation and asymmetric glyph spacing after the actual fonts load. Use robust punctuation hanging/optical adjustment only where necessary; no clipping, no changes to accessible text, no universal arbitrary offset. Inspect both languages individually.
- Size and align artwork by its visible alpha bounds, not the transparent file rectangle. Preserve proportions, aspect ratio and approved rotations. Do not stretch art to fill a box.

#### Vertical

- On centered primary screens, center the main content group (title/artwork/message/actions as applicable) in the usable framed viewport, accounting for visible visual weight. Logo, global controls and edge decorations should not accidentally push this group down or up. Keep them independently anchored where the approved composition calls for it.
- Center the complete group for each state. When artwork is removed, collapse its slot and spacing, then recenter; do not leave phantom placeholders. Keep intentional hierarchy and grouping, not identical global gaps between every element.
- Within the same template, switching languages must not resize or reposition hero artwork. Standalone button widths may adapt to the translated label, but their optical center and vertical anchor must remain stable. Conditional copy must not cause avoidable layout shifts; reserve only the space genuinely needed for both translations. Never create conspicuous blank lines between related text just to equalize language heights. If stable anchors and optical centering conflict, preserve readability and approved composition; report the tradeoff.
- No universal fixed pixel offset is approved. A preview-specific offset is not a production rule. Compare rendered screenshots with actual fonts, not just DOM measurements. Adjust using bounded template layout, not a collection of per-language hacks.

#### Responsive foundation

Mobile-first, phone-focused. Reuse the integrated responsive viewport foundation (PR #6). The frame fills the actual available dynamic viewport, with real safe-area and browser chrome handling. Reference dimensions are test fixtures, not fixed production page sizes.

- Reference iPhone 15 Pro: 393×852 CSS px; Safari usable-height fixture: 393×696.
- Also check compact 375×667 and larger 430×932, expanded/collapsed mobile browser bars, safe areas, keyboard and text scaling.
- Primary screens should not scroll unnecessarily. Keep frame and controls stationary where approved. Use bounded responsive spacing and artwork scaling first; preserve legibility and touch sizes. If accessibility or real constraints require overflow, use appropriate internal scrolling rather than clip content or shrink the entire interface.
- Do not expand page height just to fit content; do not hardcode screenshot positions, browser chrome, device dimensions, or a single fold location. S07 share/feedback and necessary editor/modal internal overflow are approved exceptions.

### MUST NOT DO
- Treat transparent image rectangles or geometric text boxes as proof of visual centering. Do not use arbitrary global offsets, fixed device canvases, unnecessary scrolling, clipped actions, phantom slots or uniform spacing between unrelated groups.
- Do not resize or move hero illustrations when switching languages; do not lock button widths merely to prevent language-related shifts.

### VERIFY
- Compare actual rendered screenshots in EN/TC at 393×852, 393×696, 375×667 and 430×932. Test mobile browser chrome, safe areas, keyboard and text scaling. Confirm hero and CTA anchors, content balance, hit areas and no unintended overlap or overflow.

## 5. Background, frame, artwork and image rendering

### MUST DO

- **Wallpaper opacity is exactly 4% (`0.04`).** Use the original wallpaper asset and the existing approved scale/repeat behavior. It must actually render behind content. Do not omit it or increase opacity to compensate for a rendering error. Apply opacity to the wallpaper layer, never to the whole page. Plain ivory is used only in explicitly approved functional areas. Do not add solid section backgrounds unless explicitly approved.
- Use the approved original decorative frame WebP, anchored flush to the viewport edges. Retain the 18px reference layout width and existing content padding. Artwork thickness must provide full edge coverage without moving the content inward.
- All four edges must be flush, visible and continuous: no missing right edge, exposed strip outside the frame, awkward corners or distorted strip direction. Inspect transparency margins and actual visible bounds; reuse the existing edge construction or correct orientation/cropping within the authorized scope. Do not approximate the frame with CSS borders.
- Use the original DigiXmas logo asset where specified, not typed branding, SVG recreation or generated substitute. Follow approved screen-specific logo placement.
- Use original WebP artwork from the approved asset package/library, with existing approved crops and placement. If multiple background illustrations are supplied on one sheet, extract them as independent assets without redrawing; preserve their approved page-specific placement, angle and visible size. Verify filenames/mapping and alpha bounds before replacing production assets. Do not indiscriminately substitute unrelated illustrations. Use the approved corresponding WebP assets consistently across editors, previews, receiver surfaces and exports; preserve transparency, aspect ratios and visible dimensions. Do not replace fonts, audio or SVG controls with artwork. Preserve original placement after extracting individual decorations; gingerbread dough decoration is exclusive to S03.
- Layering: ivory base → wallpaper → decorative frame → approved decorative artwork where it overlays the frame → legible content/interactive controls. Decorative art must not obscure text, hit areas or focus. Edge-anchored art stays attached to the intended edge across screen sizes; preserve intentional cropping. Functional artwork and explicitly approved foreground animation are exceptions to the decorative layer rule.
- No replacement illustrations, generic icons in place of art, additional ornament designs, or new decorative treatments without creative approval. Keep any missing asset visible as a reported blocker in development rather than silently inventing a replacement.

#### 5.1 Canonical artwork sizing and ornament normalization

- Determine visible alpha bounds, excluding transparent canvas padding, before calculating scale or alignment. Preserve original proportions; never stretch images to match a container.
- All five ornament types (letter, photo, teddy, snow globe, gingerbread) must have the same visible artwork height before rotation. Use the final approved Receiver PR 5 sizing as the canonical reference across S06 Sender Preview, R07 Receiver Tree, hanging states and exported tree images. Obtain the actual reference height from the approved implementation; do not invent one.
- For each ornament, scale uniformly by target visible height divided by its unrotated visible artwork height. Widths may differ naturally. Center the visible artwork, not its transparent canvas. Apply approved rotations only after sizing; never normalize rotated bounding rectangles, force equal widths or distort the original art. Preserve intentional cropping and alignment.
- Verify all five types side by side at the same scale and in actual preview, tree and exported image. If alpha fringes make bounds ambiguous, compare with the original approved artwork; do not destructively trim source assets.

#### 5.2 Photo frame apertures

- All four frame styles must use their own approved aperture bounds and clipping/mask. Uploaded photos fill the aperture completely, preserving aspect ratio; crop excess image rather than stretching or letterboxing. Keep the photo behind the decorative frame. Preserve intentional white areas of the frame itself, existing adjustment/zoom controls and the selected crop.
- Test portrait, landscape and square photos across every frame; no unintended white gaps, leakage, distortion or inconsistent crop between editor, gift slot, preview, receiver reveal and export. Reuse the same crop geometry and stored adjustment rather than independently fitting each surface.

### MUST NOT DO
- Omit wallpaper, change its 4% opacity, apply opacity to the entire page, inset the frame, expose white strips, distort frame edges or approximate original artwork with CSS.
- Use a combined decorative sheet as a single background when its elements are intended to be independently placed. Do not allow decoration to intercept functional touch areas.
- Size ornaments by transparent canvas or rotated bounding boxes, force identical widths, stretch artwork, or destructively trim originals. Do not letterbox photos inside apertures or discard saved crop adjustments.

### VERIFY
- Inspect all four viewport edges, wallpaper opacity, asset mapping, independent decoration placement and stacking, visible alpha bounds and actual aspect ratios.
- Compare all five ornament types at the canonical unrotated visible height and compare preview, tree and export. Verify every photo aperture with portrait, landscape and square images and check consistency of saved crops.

## 6. Component system

Reuse approved production components; preserve equivalent action hierarchy and screen-template differences. Sender actions may be more substantial than receiver actions. Do not flatten this intentional distinction or apply one universal button to every use case.

### 6.1 Primary stitched pill

**MUST DO**

- Default cocoa fill `#63391F`, ivory text/stitch `#F8F6F1`; approved cherry-red override only where specified. Pill radius, no solid outer border.
- 16px label, minimum 48px visible height, 24px horizontal padding, content-based width for standalone actions. Standard progression and editor Done actions keep consistent dimensions/anchors within their approved equivalent templates. Never stretch standalone buttons to fill the page. Keep center stable across language changes.
- Current primary resting shadow: `0 3px 5px rgba(99,57,31,0.24)`; this replaces the historical S05 resting-shadow value in the December 4 master. Use existing approved press behavior and verify it with the current component; do not reintroduce obsolete shadow overrides.
- Exactly one SVG stitch layer, inset 4px on all sides, equal rounded geometry based on rendered dimensions. Existing approved reference stroke 1.2px, dasharray `6 5`, rounded caps, ivory. Radius follows inset pill geometry; regenerate on resize, no stretching or uneven corner dashes. Do not use an approximate CSS dashed border, double stitch, extra ring, or raster stretch.
- Keep width stable for default/pending/success labels within a state. Preserve approved press/release behavior and reduced-motion support. Accessible hit target at least 44×44 CSS px.

**MUST NOT DO**

Do not stretch stitches, add a second stitch or border, use a CSS approximation, or make standalone actions full width by default.

**VERIFY**

Measure visible height, padding, text, shadow, one SVG and 4px inset. Inset radius = (rendered button height − 8px) / 2; verify geometry after width changes.

### 6.2 Secondary outline pill

**MUST DO**

- 13px label, minimum 44px visible height and touch height, 18px horizontal padding, content-sized. Flat/no shadow for the current approved lightweight secondary treatment.
- Use the approved outline/text color and surface for its specific role (existing cherry-red or cocoa variants). Preserve the lighter receiver outline styling. Do not add primary stitching or bulky elevation. Existing explicitly approved screen-specific exceptions remain; report any conflicting historical component styling rather than globally changing unrelated screens.

**MUST NOT DO**

No primary stitching, shadow or bulky elevation. Do not convert flat Back into this variant.

**VERIFY**

Verify 44px standard visible height and hit area, 13px label, 18px horizontal padding, approved outline and natural width.

### 6.3 Utility dashed rectangle

**MUST DO**

- Existing rounded rectangle with dashed outline, 13px label, minimum 44px visible height and target, 14px horizontal padding, no shadow. Reuse actual approved icons/semantics for Shuffle and other utility actions. Shuffle and Drag to delete use matching dashed treatment, padding, 13px labels and left-side icons; Shuffle uses a cocoa icon without colored emoji or background. Retain approved rounded-square Add Photo, Letter and Trinket controls; do not force these into pill variants. Drag-to-delete drop zones retain drag behavior rather than being converted into ordinary buttons.

**MUST NOT DO**

Do not use colored system emoji, extra icon backgrounds or convert drop zones into ordinary buttons.

**VERIFY**

Verify 44px standard height/target, 13px label, 14px padding, matching dashed treatments, left icons and functional drop zone.

### 6.4 Back navigation

**MUST DO**

- Flat cocoa text and existing chevron; no fill, border or shadow. Reference 12px/600, 18px chevron, 5px gap, at least 44px accessible target. Preserve approved left or optical-center anchor. No resurrected compact outlined Back button. Do not introduce extra Back when the screen already has an approved close/navigation path.

**MUST NOT DO**

No outlined or filled Back, duplicate navigation, or asymmetrically centered label.

**VERIFY**

Check 18px equal tracks and 5px gaps on centered Back, approved alignment and touch target in both languages.

### 6.5 Language and sound

**MUST DO**

- Reuse the original single-circle components with actual SVG icons. 44px round hit area; approved visible circle inset 2px, single approximately 1.2px cocoa outline, approved warm shadow. No second visible circle or arbitrary highlight ring.
- One EN/CN toggle, showing the language to switch to: EN mode shows CN (cocoa fill/ivory); TC mode shows EN (ivory/cocoa). Not two competing language buttons. Sound on cocoa/ivory icon, off ivory/cocoa icon. Preserve existing persistence and audio behavior; use accessible names and correct toggle semantics.
- Anchor according to existing screen safe-area rules (12px top/right reference for arrangement/editor screens), not screenshot coordinates. No unintended movement when copy changes.

**MUST NOT DO**

No double circles, gold rings, rounded-square replacements or duplicate language buttons.

**VERIFY**

Compare original control reference in EN/CN and sound on/off states against light and dimmed surfaces; check persistence, touch target and actual icon/label sizes.

### 6.6 Google sign-in

**MUST DO**

Reuse the actual approved Google sign-in component, logo, styling, accessible target and real authentication handler. Do not draw a substitute Google mark, recreate a lookalike button, or simulate login in production.

**MUST NOT DO**

Do not draw or simulate a substitute Google sign-in control or authentication success.

**VERIFY**

Compare with approved component and verify actual sign-in behavior with engineering.

### 6.7 Fields

**MUST DO**

Reuse existing field components: 13px/600 cocoa labels, left aligned; 3px label-to-field gap; 12px between field groups; minimum 44px input height as approved reference. Common outer alignment axis and consistent inner inset, radius, border and focus treatment. Responsive widths, box-sizing border-box, readable labels, correct keyboard/required semantics. Character counts sit bottom-right approximately 4px below their input. Show one localized validation message on the active surface; no duplicate or wrong-language errors. No native sizing inconsistencies, clipping or new decorative containers.

**MUST NOT DO**

No additional rectangular focus boxes, duplicate errors, wrong-language validation or read-only fields styled as editable inputs.

**VERIFY**

Check field metrics, character count placement, localized error, keyboard access and normal vs keyboard-focused appearance.

### 6.8 Pop-ups / modals

**MUST DO**

Reuse approved ivory surface, cocoa border, radius, overlay, close component and existing focus management. Default modal overlay `#392014` at 45%, visibly dimming underlying content; other explicitly approved variants remain. Transparent cocoa X, 24px visible glyph, minimum 44×44px touch area, consistent top-right placement; no extra circular or rectangular outline or surprise red background. Remove unnecessary dividers above Done actions. Information group and action group separated; preserve close/Back/Escape behavior, focus return and accessible touch targets. No accidental irreversible commit on dismissal. Fit available viewport/keyboard; internal scrolling only when necessary. Do not turn a standalone external-link page into a modal or add duplicate warning/payment steps without approval.

**MUST NOT DO**

No extra X rings, surprise red close surfaces, redundant Back, unnecessary Done dividers or irreversible action on dismissal.

**VERIFY**

Verify overlay, 24px X glyph, 44px hit target, top-right placement, approved navigation and focus return.

### 6.9 Compact receiver actions — intentional exception

**MUST DO**

Apply to R06, R06-1 and R07-2: both primary and secondary have 36px visible height, 14px label, at least 44×44px actual interactive area, 174px reference minimum width. Keep copy on one line; expand paired buttons equally when necessary while keeping the group centered. Ensure invisible hit areas do not overlap. Primary cocoa fill, ivory text and one SVG stitch layer with 4px inset and standard shadow. Secondary flat cherry-red outline/text, no shadow. Preserve breathing room around gift artwork.

The dimmed R07 tree page uses the approved compact reversed ivory primary, cocoa text/stitch and subtle primary shadow, with one-line copy. Sharing modals retain cocoa primary. Do not apply compact dimensions indiscriminately to all receiver screens or sender progression; use approved local references elsewhere.

**MUST NOT DO**

Do not apply compact sizing to all receiver screens or enlarge compact buttons to sender standards. Do not use reversed night styling in sharing modals.

**VERIFY**

Measure paired 36px visible heights, 14px labels, equal widths at least 174px, independent 44px hit areas, one-line copy and correct night/share colors.

## 7. Interaction, accessibility and strict prohibitions

### MUST NOT DO — unwanted highlights are prohibited

Do not wrap titles, subtitles, counters, messages, selected text, artwork, navigation, buttons or sections in an extra visible colored rectangle, translucent background block, outline, bounding box, shadow card, debug overlay, pill, or selection glow merely to emphasize or group them. No yellow highlight circles, blue native tap highlights, extra focus rings on ordinary touch, or CSS-generated duplicate outlines. No unsolicited containers behind copy or icons. Use whitespace, hierarchy, typography and approved components instead.

This does **not** remove intentionally approved cards, fields, actual selection states, functional outlines, stitch decoration, modals, or keyboard focus indicators. Preserve accessibility: distinguish `:focus-visible` keyboard focus from ordinary pointer/touch focus; suppress unwanted browser tap flash without disabling keyboard focus, text entry or assistive semantics. Inspect both pointer and keyboard interactions. Never solve the visual rule by globally disabling focus outlines.

**Implementation and regression contract (mandatory):**

- Applies to all sender, receiver and promotional screens, both languages, every interactive element: buttons, links, modal X, inputs/textareas, icons, illustrations, gift slots, drawers, ornaments, playback and drag/drop zones. No unapproved yellow, gold, blue, black or other highlight rectangles or rings on ordinary touch/mouse interaction, including initial modal autofocus, opening/closing, focus restoration, navigation, dragging or dropping. Read-only content must not resemble an editable field.
- Inspect shared CSS and component overrides for `:focus`, `:focus-visible`, `:focus-within`, `:active`, `:hover`, `outline`, `box-shadow`, `-webkit-tap-highlight-color`, selected/drag states and programmatic focus. Trace computed styles and event/focus behavior; fix root causes rather than hiding one screenshot symptom. Preserve actual selection semantics and intentional borders.
- Keyboard focus must remain visible, contrast adequately and follow the approved component geometry/palette; no generic rectangular ring around a circular or irregular control. Never use a blanket outline reset that removes accessible focus. Preserve text selection, caret, input validation and assistive technology semantics.
- Test default, hover, pressed, pointer-focused, keyboard-focused, selected, disabled and modal states on mobile Safari and Chrome, including repeated navigation. Add applicable shared-component regression tests and visual evidence. An existing accent token is not permission to introduce a highlight. Do not call this complete without checking recurrence.

### MUST DO — interaction and feedback

- Use existing press/release and functional interaction patterns. Animation only when explicitly approved per screen. No extra confetti, pulse, bounce, jiggle or scale animation by default. Locked receiver drawers jiggle on tap only, not automatically. Where gift movement was approved as rotational jiggle, do not replace it with size pulsing.
- Success only after the real operation succeeds. No fake redemption, login, copy, share, wrap, submission or payment success. Prevent duplicate irreversible actions; use real loading/error/retry behavior. Grey means unavailable, not successful. Preserve success CTA styling and position when label changes; no extra confirmation line unless explicitly approved (e.g. S07 optional note acknowledgment).
- Use approved functional SVG/icons rather than system emoji substitutes (e.g. cocoa triangular playback icon, not ▶️ emoji). During drag interactions only the gift artwork moves; date/slot geometry stays stationary; entire trash drop zone remains functional. Stop gift attention animation immediately when grabbed.
- Preserve functionality, sound preferences, reduced-motion preferences, keyboard access, accessible labels and semantic state. No accidental changes to data, authorization, countdown, navigation or quota logic while refining visuals.

### VERIFY
- Inspect actual computed styles and repeated pointer/touch, keyboard, modal autofocus/restoration, selection and drag states. Verify real mobile Safari and Chrome, preserve accessible keyboard focus and add shared regression coverage.
- Verify approved audio, real success/error feedback, touch targets, reduced motion and stable slot geometry. Never claim a simulated operation is production success.

## 8. Local exceptions and source boundaries

### MUST DO
- Use the latest explicitly approved screen handoff for exact composition, artwork placement, strings, animation origins/timings and navigation behavior. The global master defines reusable rules; the local handoff defines their approved application.
- Preserve standard sender and scoped compact receiver variants (§6.9), the approved cherry-red wrap primary, reversed ivory tree night-state primary, approved local overflow and other documented exceptions. The S07 feedback section uses the continuous 4% wallpaper, not a separate solid surface. These are scoped permanent design requirements, not permission to redesign other screens.
- Maintain approved local behavior and copy. Report an ambiguous or conflicting reference to the relevant owner; do not silently select a new design.

### MUST NOT DO
- Treat a local exception as a global token or import obsolete prototype overrides. Do not store temporary correction tasks, pending asset revisions, exact screen copy inventories or launch blockers in this master.

### VERIFY
- Identify the approved local source for each exception and verify the actual rendered result. The extracted local-reference notes accompanying this revision are a handoff aid, not a competing master or new approval.

## 9. Mandatory QA gate — before requesting creative review

### MUST DO / VERIFY

Test every affected screen, state, modal and language. Do not ask Melody to repeatedly discover violations of already approved global rules.

### Test matrix

- EN and TC, correct actual loaded fonts, each relevant state (initial, pending, success, error, disabled, modal open/closed, language toggle, sound toggle).
- 393×852 and 393×696 at minimum; 375×667 and 430×932 for responsive checks; real mobile Safari and Chrome where available. Record which environments were actually tested. Include browser chrome, keyboard, safe areas, text scaling, longer localized labels and reduced motion where applicable.
- Verify real functional behavior against the backend, not just mocks. Clearly label simulations or unavailable services.

### Visual acceptance checklist

- [ ] Correct actual rendered heading/body fonts for both languages; no silently substituted glyphs/families.
- [ ] Visible horizontal optical axis shared by title, subtitle, artwork and CTA label as intended; punctuation, asymmetric icons and transparent canvas accounted for.
- [ ] Entire main content group vertically balanced, independent of logo/global controls where specified. No arbitrary fixed offset, phantom art slot, oversized spacer or language-specific drift.
- [ ] Adjacent title/subtitle gap follows approved 4px pattern where applicable; signature attached to message; information/action grouping and line breaks correct.
- [ ] Original logo and artwork; correct alpha bounds, aspect ratios, layering, approved crops and edge anchoring.
- [ ] Original wallpaper visible at exactly 0.04 opacity; approved frame visible and flush on all four edges, no exposed outer strip.
- [ ] Correct button hierarchy and sender/receiver variant; correct label size, min height, padding, width, shadow and SVG stitch geometry. No double outlines or stretched stitches.
- [ ] Original single-circle language/sound controls and original Google sign-in component; no unintended touch highlight, extra ring or decorative box anywhere.
- [ ] All approved copy, punctuation, capitalization and translations preserved; no accidental cutoffs or redundant wording.
- [ ] No unwanted page scroll, clipping or inaccessible actions; necessary internal scroll works; actual hit targets at least 44×44 where applicable.
- [ ] Full overlap audit: text/text, text/control, control/control, art/content, frame/content, overlays, global controls and hit areas. Inspect visible alpha bounds and rotated artwork, not just rectangles. Intentional decorative overlap remains legible and nonblocking.
- [ ] Correct press, disabled, loading, success, failure and retry behavior; accessibility focus still visible for keyboard; no unsolicited animations.

### Additional mandatory regression coverage

- [ ] Verify brand spelling in all localized user-facing strings, metadata, email and sharing templates; verify equivalent display-role fonts in both languages.
- [ ] Verify actual pointer/keyboard focus and modal autofocus/restoration, drag/drop and repeated navigation; no prohibited highlight boxes or lost keyboard access.
- [ ] Verify every photo aperture with portrait, landscape and square images; compare saved crops across surfaces and exports.
- [ ] Verify all five visible ornament heights before rotation, stationary tree and consistent export geometry.
- [ ] Verify all corresponding WebP assets, transparent bounds, independent decoration positions and frame coverage.
- [ ] Verify standard sender and compact receiver sizing separately; confirm paired buttons and invisible hit areas.
- [ ] Verify approved sound effects, recording/playback and sound toggle behavior.
- [ ] Complete affected end-to-end journeys in EN/TC against the actual backend; coordinate technical verification with Jolene and do not change backend logic in a UI PR.
- [ ] No production sample-data banners, fake authentication, placeholder assets or review-only controls.

### Evidence and discrepancy report

Provide local review links and actual rendered screenshots for affected states/languages/viewport fixtures. Include the font-loading evidence and note any missing real-device or backend checks. Geometry measurements and automated tests support visual QA but do not substitute for inspecting actual screenshots. Never label an untested case as passed.

| Screen/component/file | Expected rule & source | Actual issue/evidence | Resolution/scope | Status |
|---|---|---|---|---|
| Example: TC result title | Optical alignment with loaded LXGW | Screenshot / actual font evidence | Correct template alignment | Fixed / pending creative QA |

Report overlaps with viewport, language, state, affected elements, severity and proposed adjustment. Distinguish fixed, pending verification, blocked and out-of-scope. If none found, state what was actually compared. Do not mark unresolved blocking defects as passed. No PR submission until required review/approval workflow is satisfied.

### MUST NOT DO
- Ask Melody to discover violations already covered by these rules, mark an untested case as passed, use DOM measurements as a substitute for screenshots, or introduce unrelated fixes just because an audit finds them.

## 10. Change control

### MUST DO
- Maintain one canonical `DIGIXMAS-DESIGN-SYSTEM.md` in the repository (recommended root). Reference it from agent instructions and UI tasks. Record explicit approved changes with date, scope and superseded rule. Archive earlier versions as history.
- Keep implementation improvements and production QA findings in the existing Final UI Consistency PR tracker; keep local composition and exact copy in approved screen handoffs. Only explicit creative approval changes design standards. Coordinate shared and technical decisions with Jolene.

### MUST NOT DO
- Maintain competing active masters or interpret a bug report, proposed improvement or unresolved question as a new permanent standard.

### VERIFY
- Before updating the master, distinguish permanent requirement, local exception and temporary task. Preserve all applicable approved requirements and report ambiguities.

---

**Revision provenance:** Restructured from the supplied v2.1 master and recorded tracker decisions. Reference values (including the 4px adjacent title/subtitle gap, named title sizes, stitch stroke/dash values, control metrics and field metrics) are retained from the supplied source, not independently re-approved or verified against production. Exact ornament target height, actual font/asset paths, local screen references and production components must be retrieved rather than guessed. No repository, PRD or shared file was modified or audited in preparing this revision.
