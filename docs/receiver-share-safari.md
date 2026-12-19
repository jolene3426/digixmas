# Safari receiver image export

Base: `main` at `7b8624a`. Fix: `fix/receiver-gift-share`.

## Cause and reproduction

WebKit can resolve the first `html-to-image` SVG rasterization before its embedded images are painted. The recipient's original photo has already decoded, and the export contains its caption, but both the photo and frame are missing. This matches the reported JPEG.

In a credential-free local worktree, a synthetic 1638 × 2048 photo with frame 2 reproduced the failure when sharing immediately after the photo decoded. Waiting for fonts or taking a screenshot before exporting hid the failure. The downloaded 1179 × 2088 JPEG had **0 cyan photo pixels**. Decoding and drawing the same frozen SVG again produced the photo without fetching new resources. This distinguishes the rasterization failure from missing media or an oversized output canvas. Related upstream reports: [html-to-image #361](https://github.com/bubkoo/html-to-image/issues/361) and [#488](https://github.com/bubkoo/html-to-image/issues/488).

## Change

`share-canvas.ts` uses the existing HTML capture for text and paints decoded image bitmaps directly onto the canvas on WebKit. Merely repeating SVG rasterization still failed with larger square photos, including when using fresh decode contexts. The final approach avoids embedding these images inside SVG. It preserves their layout offsets, centered cover/contain fit, clipping, stacking and opacity. Chromium and other engines retain the existing single capture. Both receiver gift export and tree ornament export use this helper. Rotation, typography, JPEG settings and sharing retry behavior remain in their existing callers. No dependency or server change is needed.

## Verification

Run without `.env.local` or production credentials:

```sh
npm run build
npx playwright-core install chromium webkit
node e2e/receiver-gift-share.mjs
npm test
npm run test:ui
```

The image regression uses local synthetic media and intercepts every recipient API. It blocks external browser requests. It checks downloaded JPEG pixels across Chromium and WebKit, four frames, portrait/landscape/square photos, EN/TC and 375 × 667, 393 × 696, 393 × 852 and 430 × 932 viewports. It also checks the frame pixels, photo area agreement within 2% between engines, file sharing with an expired activation followed by a fresh tap, tree export, all four other gift types, unavailable-media errors and separate visible action targets. Native sharing is simulated; no external message is sent. Screenshots and JPEGs are saved under `output/playwright/gift-share/`.

Final results:

| Check | Result |
| --- | --- |
| Production build | Passed |
| Image regression | 44 image-content checks passed; formerly blank frame-2 WebKit case now has 275,303 cyan photo pixels |
| Unit suite | 333 passed, 0 failed |
| Shared UI browser gate | Passed, including existing font, touch/mouse, focus and navigation assertions |
| Changed-file lint | 0 errors; one existing `receiver.tsx:173` Hook dependency warning |
| Diff whitespace check | Passed |

Physical iPhone Safari, the OS share sheet and saving to Photos require device verification; Playwright WebKit is the browser engine test. No production data was used and no deployment was performed.
