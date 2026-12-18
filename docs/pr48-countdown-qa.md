# PR #48 review and verification

Reviewed the complete PR from merge base `cfc7eec27b16230346436ec4c412a0de02ff147a` through `241158d02580d47f2fe9f2d6557c8deecb4fb47d`, then reviewed the fixes in this branch. Product authority: Jolene's December 18 requirements for packing-day countdowns. Visual authority: `DIGIXMAS-DESIGN-SYSTEM.md` v3.0, `DIGIXMAS-UI-QA-CHECKLIST.md`, the existing S06/receiver components and original artwork. No new design or artwork was introduced.

## Standards review

One finding, fixed: S06 used the bounds of the open-drawer artwork as its interactive targets. At 430×932, Day 1 ended at y=328.6875 and Day 7 began at y=328.140625, a real 0.546875px overlap. At compact sizes some targets were also smaller than 44px. This failed the master overlap/touch-target gate.

Targets now use the existing receiver drawer-face coordinates, centered with a minimum 44×44px area. A 300px minimum house/stage height keeps neighboring targets separate at the compact fixture. The countdown house uses the receiver's original 1100×1375 coordinate space and 834×1189 crop; its closed and open layers share the same transform. Fixed-date artwork and individual drawer patches remain in use for fixed calendars.

The original 0.5px overlap assertion was retained. Coverage now also checks viewport bounds, minimum target size, unobstructed corners/centers, alignment to the rendered drawer faces, identical closed/open image bounds and each drawer's clipping coordinates.

## Spec review

One finding, fixed: after January 1 the UI hid payment entry, but checkout POST could still create a payable Polar checkout. Checkout now validates the sender's time zone and applies the same season cutoff before provider calls or database writes. Current clients send their browser time zone; older clients omitting it use Taipei. The client displays the existing bilingual season-closed message. Webhooks, refunds and existing-calendar access remain available.

Packing finalization saves its timestamp, countdown mode, start date and sender time zone in one transaction. A successful duplicate returns its original result before checking the season cutoff. Claim preserves the existing date and time zone; reminder/profile updates preserve the packing time zone. Recipient content, progress and private-media authorization use the stored schedule.

## Reproducible local verification

The first pushed fix passed local verification but CI's Node 24.11.1 aborted inside PGlite after four passing promo-store tests: `Check failed: jit_page.has_value()`. This was a native runtime crash, not a failed assertion. The signature matches the reported [Node/V8 PGlite crash](https://github.com/nodejs/node/issues/67556) and [Wasm import-wrapper reclamation issue](https://github.com/nodejs/node/issues/66366). The existing `--no-wasm-code-gc` flag did not prevent this run's crash. `npm test` now also raises the Wasm wrapper tiering budget, keeping wrappers on their baseline implementation, as in this [documented workaround](https://github.com/taucad/tau/commit/bec2a9f2d98130fbf35d2629a7674bfff0b07432). Test assertions, concurrency and production runtime are unchanged.

shortcut: The high wrapper tiering budget is a Node 24 test workaround; remove it after validating a runtime with the upstream V8 fix.

No production credentials or services are needed:

```sh
npm ci --no-audit --no-fund
npm run build
npm run lint
npm test
npx playwright-core install chromium
UI_SCREENSHOTS=output/playwright/pr48 npm run test:ui
```

The UI suite launches its own loopback production server with reminders disabled and no database credentials. API responses, authentication and the claim page's SSR greeting props are synthetic fixtures. `packed-countdown.test.mjs` separately exercises the real greeting/query mapping and persistence against PGlite. Mail and Polar calls are simulated; no real mail or payment is sent.

| Area | Verification |
| --- | --- |
| Date boundaries | December 19/20, December 25, December 31/January 1; dates use the sender's zone |
| Late claim | December 20 packing + December 22 claim exposes three gifts; fourth content and media stay locked |
| Cross-zone | Taiwan packing is immediately Day 1 in a US browser; Day 2 unlocks at the next Taipei midnight; changing settings/re-entering preserves it |
| New Year | December 31 packing gives 2 gifts on January 1, 6 on January 5 and 7 on January 6; duplicate finalize still returns the original calendar |
| Reminders | No premature final; January 6 final sends once; repeat dispatch/queue does not send again; saved language/mode is retained |
| Existing calendars | Fixed/claim-based schedules, saved artwork mode, recipient binding, opens and hung progress are preserved |
| S05 | Both original choices on December 19; packed explanation/Day labels from December 20; an editor left open at midnight switches modes |
| S06 and saved preview | Both artwork versions; all seven countdown drawers open/close; 44px targets and no overlap; saved preview stays accessible on January 1 |
| Claim and recipient | Both claim artwork versions; receiver canvas pixels match countdown assets and open-drawer crops; locked fourth drawer does not call open API |
| Completion | Countdown completion copy, 48 snowflakes and snowfall animation; snow state uses the saved seventh date |
| Responsive/languages | EN/TC at 375×667, 393×696, 393×852 and 430×932; screenshots retained for each affected state |
| Typography and interaction | Actual Comic CAT/LXGW Marker Gothic heading fonts and Manrope/Huninn body glyphs; existing shared mouse/touch, keyboard, modal focus and navigation gate retained |

Local final results on December 18: build passed, 310/310 tests passed with no skips, and the complete pinned-Chromium UI suite passed. Lint passed with 0 errors and 23 warnings; the same warnings already exist in the original head's CI. The new-head CI result is recorded in the delivery report because CI starts after this commit is pushed.

## Migration release prerequisite

Both migrations are required. 026 adds `allow_early_start=false` and nullable `start_date`, but its constraint rejects dates after December 19. 027 removes that constraint. A 026-only deployment cannot save a December 20–31 packing date. Neither migration bulk-updates an existing calendar. The isolated migration test preserves the recipient, dates, consent, opened state and hung state, then verifies a December 31 start finishes on January 6.

Production schema state has **not** been inspected or changed. Preview deployment success does not establish production migration state. An authorized database operator must check the ledger **and** actual columns/constraints before merging into an automatically deployed production branch:

```sql
SELECT name, ran_at FROM digixmas.migrations
WHERE name IN ('026_flexible_countdown.sql', '027_claim_based_countdown.sql')
ORDER BY name;

SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'digixmas'
  AND ((table_name = 'gifts' AND column_name = 'allow_early_start')
    OR (table_name = 'recipient_settings' AND column_name = 'start_date'));

SELECT conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid = 'digixmas.recipient_settings'::regclass AND contype = 'c';
```

Expected: both ledger entries, a non-null boolean `allow_early_start` defaulting to false, a nullable date `start_date`, and no check constraint capping it at December 19. If the ledger or schema differs, reconcile it before applying only the missing approved migration. The repository's production build deliberately skips automatic migrations.

## Remaining manual verification

Physical mobile Safari/Chrome, real browser bars/keyboard/safe areas, actual Google login, hosted database/blob delivery, real mailbox delivery and real Polar checkout were not exercised. The browser matrix uses Chromium mobile-size fixtures, and delivery/provider tests use local fakes. Final creative approval remains with the product owners. No merge, production migration, production data operation or manual deployment was performed.
