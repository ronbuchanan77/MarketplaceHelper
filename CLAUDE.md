# MarketplaceHelper: agent instructions

A Chrome extension (Manifest V3) for Facebook Marketplace. `README.md` has the layout and setup, and `spec.md` has the behaviour, data schema and AI contract. Update `spec.md` when behaviour changes.

This repo is public. Keep API keys and real listings, sellers and messages out of it.

## Build and test
- `npm run typecheck`, then `npm run build`. There is no test suite.
- To try a change, reload the extension from `dist/` in `chrome://extensions`. It needs the owner's signed-in Facebook tab, so ask the owner to check it and say exactly what to look for.

## How it works
- **Two builds.** Content scripts can't be ES modules, so `vite.content.config.ts` builds `content.js` separately, after the main build.
- **Side panel per tab.** The manifest has no `default_path`, and `openPanelOnActionClick` is off. `openPanelInTab` must run synchronously inside the click or shortcut handler, or Chrome refuses to open the panel.
- **Reading Facebook.** Its class names are random. Rely on URL patterns (`/marketplace/item/<id>`), ARIA roles and visible text.
- **Our labels on cards** come from CSS generated content, so they never reach the text sent to the AI.
- **Selection overlay** lives in a Shadow DOM on `<html>`, so Facebook's CSS can't touch it.
- **Discard and Restore from a card** go through the service worker, which shares the side panel's storage lock.
- **Claude calls** from the browser need the `anthropic-dangerous-direct-browser-access` header.

## Decisions
- Send the AI only listing text and the profile criteria. Images and URLs stay in the browser.
- The default models must work for a first-time user without a visit to Settings. When changing one, check it against the provider's current model list and update `README.md`, `src/types/index.ts` and `src/lib/storage.ts` together. Map a retired model to its replacement in `storage.ts`.
- The "Not Matched" reason sits on the listing card, at most 25 characters.
- Page marks build up across grid scans until the user chooses Clear.

Record a new lasting decision here in one line.
