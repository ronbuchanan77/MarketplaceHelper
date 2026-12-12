# CLAUDE.md — Implementation Guidelines for MarketplaceHelper

## 1. Tech Stack & Architecture
Build **MarketplaceHelper** as a clean, modern **Chrome Extension (Manifest V3)**:
- **Build Tool:** Vite + `@crxjs/vite-plugin` (or clean Vite multi-entry build for `sidepanel.html`, `background.ts`, and `content.ts`)
- **Frontend (Side Panel):** React 18 + TypeScript + Tailwind CSS + Lucide Icons (`lucide-react`)
- **Storage:** `chrome.storage.local` wrapped in a typed storage helper (`src/lib/storage.ts`)
- **No Backend Required:** All AI API calls (`generativelanguage.googleapis.com` and `api.anthropic.com`) are made directly from the extension's background service worker or side panel using user-supplied API keys.

## 2. Directory Structure
```text
marketplace-helper/
├── manifest.json
├── package.json
├── tsconfig.json
├── vite.config.ts
├── sidepanel.html
└── src/
    ├── types/
    │   └── index.ts              # Shared TypeScript interfaces
    ├── lib/
    │   ├── storage.ts            # Typed chrome.storage.local helpers
    │   ├── ai/
    │   │   ├── index.ts          # Unified provider router
    │   │   ├── gemini.ts         # Gemini REST API client (structured JSON)
    │   │   ├── claude.ts         # Anthropic Messages API client (anthropic-dangerous-direct-browser-access header)
    │   │   └── prompts.ts        # System/user prompt builders for Grid & Detail modes
    │   └── messaging.ts          # Typed chrome.runtime message passing
    ├── background/
    │   └── service-worker.ts     # Side panel opening behavior & message relay
    ├── content/
    │   ├── index.ts              # Entry point: listens for scan triggers & runs MutationObserver
    │   ├── overlay.ts            # Drag-to-select crosshair rectangle UI (Shadow DOM isolated)
    │   ├── extractor.ts          # DOM bounding-box intersection & clean text extraction
    │   └── discardMarker.ts      # Dims & badges discarded listing cards on Facebook Marketplace
    └── sidepanel/
        ├── main.tsx
        ├── App.tsx
        └── components/
            ├── Header.tsx        # Profile selector + settings trigger
            ├── ScanControls.tsx  # Trigger drag-selection & show scan status
            ├── MatchList.tsx     # AI recommended matches with Save/Discard actions
            ├── ShortlistTab.tsx  # Saved listings + AI analysis + user notes
            ├── DiscardedTab.tsx  # Discarded listings + Restore action
            ├── ProfileModal.tsx  # Create/Edit Search Profile (Prompt, Must-Haves, Dealbreakers)
            └── SettingsModal.tsx # Gemini/Claude API keys & model selection
```

## 3. Critical Implementation Details

### 3.1 Manifest V3 (`manifest.json`)
- Permissions required: `["sidePanel", "storage", "activeTab", "scripting"]`
- Host permissions:
  - `"https://www.facebook.com/*"`
  - `"https://generativelanguage.googleapis.com/*"`
  - `"https://api.anthropic.com/*"`
- Set `side_panel.default_path` to `"sidepanel.html"`.
- In `background/service-worker.ts`, call `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` so clicking the extension icon opens the Side Panel directly.

### 3.2 Drag-to-Select Overlay (`src/content/overlay.ts`)
- Mount the selection overlay inside a **Shadow DOM** container attached to `document.documentElement` so Facebook's CSS never interferes with the crosshair or selection box.
- Pressing `Escape` or right-clicking cancels selection mode cleanly and removes the overlay.
- While dragging, draw a crisp selection box (`border: 2px solid #2563eb; background: rgba(37, 99, 235, 0.12)`) and highlight intersected listing cards in real time so the user gets immediate visual feedback of what will be captured.

### 3.3 Facebook Marketplace DOM Extraction (`src/content/extractor.ts`)
- **Resilience to Obfuscated Classes:** Facebook uses randomized utility class names. **Never rely on minified CSS class names.**
- **Grid Card Extraction Strategy:**
  1. Query all anchor elements matching `a[href*="/marketplace/item/"]`.
  2. Extract `listingId` via regex `/\/marketplace\/item\/(\d+)/`. Deduplicate by `listingId` (since a card may contain multiple nested links or wrappers).
  3. Check if the anchor's `getBoundingClientRect()` intersects the user's drawn selection rectangle.
  4. Extract visible text nodes inside the card anchor (`element.innerText.split('\n').map(s => s.trim()).filter(Boolean)`).
  5. Parse the text lines heuristically:
     - Price lines typically match currency patterns (`/^([A-Z]{0,3}\$|€|£)\s?[\d,]+/`). If two prices appear, the first is the current price and the second is the original price.
     - Location lines typically appear last and often contain a comma (`"Ottawa, ON"`) or distance (`"Within 20 km"`).
     - The remaining primary line is the `title`.
     - Also pass `rawLines` (joined with `" | "`) as a fallback field so the LLM still sees all text even if Facebook alters line order.
- **Detail Page Extraction Strategy:**
  1. Collect all visible leaf text elements (`TreeWalker` filtering `NodeFilter.SHOW_TEXT`) whose parent element's `getBoundingClientRect()` intersects the selection rectangle.
  2. Ignore text inside `<script>`, `<style>`, `[aria-hidden="true"]`, or navigation headers.
  3. Deduplicate consecutive identical strings and join with `\n`.

### 3.4 Anthropic Direct Browser Access Header
When calling `https://api.anthropic.com/v1/messages` directly from the extension, include the required header:
```ts
headers: {
  'content-type': 'application/json',
  'x-api-key': apiKey,
  'anthropic-version': '2023-06-01',
  'anthropic-dangerous-direct-browser-access': 'true'
}
```

### 3.5 AI Prompt & Response Contract (`src/lib/ai/prompts.ts`)
- **Grid Scan Input:** Send ONLY `{ profile: { prompt, mustHaves, dealbreakers }, candidates: [{ id, text }] }`. Do NOT send URLs or images.
- **Grid Scan Output JSON Schema:**
  ```json
  {
    "matches": [
      {
        "id": "1234567890",
        "confidence": "high",
        "reason": "Carbon 29er MTB priced well at C$800, though seller truncated title—verify XC geometry."
      }
    ],
    "rejected": [
      { "id": "9876543210", "reason": "Alloy frame" }
    ]
  }
  ```
- `matches` holds only items that plausibly match the user's criteria. Every other candidate goes in `rejected` with a terse 2–4 word reason (at most 25 characters, it must fit on a small card), shown on the listing card on the Marketplace page as "Not Matched — <reason>".

### 3.6 Discarded Listing DOM Dimming (`src/content/discardMarker.ts`)
- Maintain an in-memory `Set<string>` of discarded `listingId`s for the active Search Profile.
- Listen for `chrome.storage.onChanged` so whenever a user clicks **Discard** or **Restore** in the Side Panel, the active Marketplace tab updates immediately without a page reload.
- Use a debounced `MutationObserver` (250ms) to scan newly loaded Marketplace feed items and apply `data-mph-discarded="true"` styling + a small `"Discarded"` pill badge.

## 4. Implementation Order for Claude Code
1. Initialize Vite + React + TypeScript + Tailwind project and configure `manifest.json` for MV3 Side Panel.
2. Implement `src/types/index.ts` and `src/lib/storage.ts` with default sample Search Profiles (e.g., `"24hr XC Carbon MTB"`).
3. Build the content script (`overlay.ts`, `extractor.ts`, `discardMarker.ts`) and verify Shadow DOM drag-selection and card text extraction on Facebook Marketplace.
4. Implement the AI provider modules (`gemini.ts`, `claude.ts`, `prompts.ts`) with strict JSON parsing and error handling (missing API key, quota errors, network errors).
5. Build the Side Panel UI (`App.tsx` and components) connecting scan triggers, match cards, Shortlist/Discarded tabs, Profile CRUD, and Settings.
6. Verify build (`npm run build`) produces a clean `dist/` folder ready to load via `chrome://extensions` ("Load unpacked").