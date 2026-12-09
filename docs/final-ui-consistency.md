# Final UI Consistency PR backlog

| Area | Evidence | Proposed follow-up |
| --- | --- | --- |
| TC display headings on earlier screens | S03, S06-1 and S07 map TC display headings to Workshop Marker (LXGW Marker Gothic). S04 and S05 use the existing workshop declarations. | Audit earlier screens for consistent application of the confirmed TC display font. |
| Earlier primary CTA geometry | The existing S04/S05 stitched variant has a 5px SVG inset and fixed 22px radius. The master specifies a 4px inset and radius based on rendered height. | Audit previous Next and editor Done variants against their approved templates, then update in a coordinated pass after approval. |
| Global sound controls | The original approved reference uses a single outline and retains the existing icon, dimensions and shadow. The language-toggle colors and geometry now use the shared component. | Defer the sound-control rollout to the Final UI Consistency PR. Verify rendered language and sound states and keyboard focus across sender and receiver. |
| Comic CAT distribution | The repository retains attribution and commercial-use documentation. Explicit web embedding terms are still unconfirmed. | Retain the existing font and obtain explicit confirmation before any new distribution change. |

## Sender final UI evidence

The [EN and TC review index](http://127.0.0.1:49427/review.html) uses the actual local product and isolated synthetic fixtures.

| Corrections | Verified locally | Remaining |
| --- | --- | --- |
| QA-001, NEW-01/02/04 | Shared mouse and touch gate passed on rerun. Landing closed and open states have identical bounds. | Physical Safari/Chrome focus, landing knock and drag-to-delete bounds. |
| QA-002/003 and ASSET | New house WebPs round-trip to their transparent originals. All seven sender drawers open individually. Receiver calendar renders multiple opened drawers. | Physical seam and clipping checks. Preserve the PR5 tree with its approved lighting, the registered mailbox and distinct placeholders. The archive candidates differ. |
| QA-005 | Twelve frame and orientation combinations use cover-fill in the editor. Shared cover-fit also verified in two reopened photo states and their JPEGs. Seven-ornament tree exported with photo pixels. | Remaining export combinations, delayed media, native file saving and hosted parity. |
| QA-004/006/006B | Muted hint appears, restarts on repeat and clears. Teddy has an aspect-preserving image and SVG play icon. | Physical microphone and audio. |
| QA-008/010/011 and NEW-03 | Chrome platform glyph data verified Comic CAT and Manrope in EN, LXGW Marker Gothic and Huninn in TC on S04, teddy editor, S06 and S07. | Other modal, error and conditional glyph coverage, optical review and font distribution terms. |
| QA-007 and S06–S07 | Share backdrop uses continuous wallpaper. Wrap reached Share through the synthetic submission API. | Divider treatment, approved preview disclaimer and confetti origin confirmation. |
| Audit A and delivery | 145 tests passed with one skip. Offline build used bundled Geist in the test environment. Production typography is unchanged. | Native Google, media and quota/retry QA, full hosted verification, and reconciliation after Promo merges. |

### Quota and checkout review

The local review index includes available, loading, failed, exempt, zero, checkout available, checkout unavailable and mid-session exhaustion scenarios. An isolated Chrome run verified the first seven in both languages. It also verified that a mocked checkout confirmation preserves the original tab, recipient and submission key through the successful retry, link copy and return to Workshop.

Sender uses Jolene's existing checkout API contract. The controlled Polar endpoint, callback and paid entitlement remain dependencies of PR #25. Keep the checkout flag disabled until that work is integrated and its server-side gating is confirmed.
