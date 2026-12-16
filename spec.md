# MarketplaceHelper — Product & Technical Specification

## 1. Overview
**MarketplaceHelper** is a Manifest V3 Chrome Extension (using the Chrome Side Panel API) that acts as an AI-powered shopping assistant for Facebook Marketplace. Instead of relying on Facebook's limited keyword search, the user browses Marketplace normally, uses a drag-to-select overlay on the page to capture visible listings (or listing details on an item page), and sends **clean, minimal text payloads** (no images or raw HTML) to Gemini or Claude to identify matching items.

## 2. Core User Workflows

### 2.1 Search Profile (Prompt) Management
Users can create, edit, switch between, and delete **Search Profiles** in the Side Panel. Each profile stores:
- **Profile Name** (e.g., `"24hr XC MTB"`, `"Bunkhouse Camper"`)
- **Goal Prompt** (e.g., `"I'm looking for an all carbon XC MTB suitable for a 24hr adventure race"`)
- **Must-Haves / Constraints** (optional structured notes, e.g., `"Carbon frame, 29er, hardtail or short-travel XC, size L/XL, under C$3,500"`)
- **Dealbreakers** (e.g., `"Enduro/downhill bikes, gravel bikes, alloy frames"`)
- **Scoped History:** Each profile maintains its own separate list of **Discarded** and **Shortlisted (Saved)** listings so actions in one search do not pollute another.

### 2.2 Grid Scan Mode (Marketplace Browse / Search Results)
1. User clicks **"Select Area to Scan"** in the Side Panel (or presses a keyboard shortcut like `Alt+S`).
2. A lightweight translucent crosshair selection overlay activates over the active Facebook Marketplace tab.
3. User clicks and drags a rectangle over the listing cards they want evaluated.
4. **Local DOM Extraction & Pre-Filtering (Zero Images Sent):**
   - The content script finds all Marketplace item links (`a[href*="/marketplace/item/"]`) whose bounding boxes intersect the user's drawn rectangle.
   - For each intersected card, it extracts:
     - `listingId`: Extracted from `/marketplace/item/<ID>/`
     - `url`: Clean canonical item URL
     - `price`: Current price text (e.g., `"C$800"`) and original crossed-out price if present
     - `title`: Listing title text (e.g., `"Apollo Aspire Carbon 29inch Mount..."`)
     - `location`: Location text (e.g., `"Ottawa, ON"`)
   - **Pre-filter:** Any `listingId` already marked as `discarded` in the active Search Profile is immediately skipped before making any AI request.
5. **Minimal AI Evaluation:**
   - Only the compact JSON array of un-discarded candidate items (`id`, `title`, `price`, `location`) + the active Search Profile's criteria are sent to the configured AI provider.
   - The AI returns a structured JSON list of matches with a `matchScore` (1–100 or High/Medium), a brief 1-sentence `reason` explaining why it fits (or caveats like truncated title), and extracts specs inferred from the title.
6. **Side Panel Results & Page Badges:**
   - Matching items appear as interactive cards in the Side Panel.
   - Clicking a card navigates the active tab (or opens) that listing's detail page.
   - Each card has quick actions: **Save to Shortlist** and **Discard**.
   - Discarded items are immediately dimmed/badged (`opacity: 0.35` + `"Discarded"` pill) directly in the Marketplace DOM whenever encountered on the page.

### 2.3 Detail Page Evaluation Mode (`/marketplace/item/...`)
1. When viewing an individual listing detail page, the user can click **"Select Text to Analyze"** (or **"Analyze Whole Description"**).
2. Using the drag-to-select overlay on the description/specs area, the content script extracts all visible innerText inside the selected rectangle (deduplicated, whitespace-normalized, zero images).
3. The extension sends this text + the listing's `listingId`, `title`, `price`, and the active Search Profile to the AI.
4. The AI returns a detailed breakdown:
   - **Verdict:** Strong Match / Potential Match / Pass
   - **Pros / Matching Criteria**
   - **Red Flags / Missing Info** (e.g., `"Frame size not listed—ask seller"`, `"2019 model, check suspension service"`)
   - **Suggested Question to Ask Seller** (1–2 concise questions tailored to the missing specs).
5. User can **Save to Shortlist** (attaching the AI summary) or **Discard** right from the result card.

### 2.4 Discarded & Shortlisted Management
- **Shortlist Tab:** Displays saved listings for the active Search Profile with their title, price, location, clickable link, AI notes, and an optional user note field.
- **Discarded Tab / Counter:** Shows count of discarded items for the active profile, with ability to view and "Restore" accidentally discarded listings.
- **Persistent DOM Dimming:** A `MutationObserver` on `facebook.com/marketplace` watches for newly rendered listing cards (`a[href*="/marketplace/item/"]`) as the user scrolls and automatically applies a subtle dimmed overlay + `"Discarded"` badge to any `listingId` in the active profile's discard list.

## 3. AI Provider & Token-Minimization Strategy
- **BYOK (Bring Your Own Key):** Stored securely in `chrome.storage.local` (never transmitted anywhere except the official provider API endpoints).
- **Supported Providers & Default Models:**
  - **Google Gemini:**
    - Fast / Low-Cost Default: `gemini-3.8-flash` (ideal for grid scans and detail text extraction)
    - Deep Reasoning Option: `gemini-3.1-pro-preview`
  - **Anthropic Claude:**
    - Fast / Low-Cost Default: `claude-haiku-5-5`
    - Deep Reasoning Option: `claude-sonnet-5-5`
- **Strict Payload Minimization:**
  - **Never** capture screenshots, base64 images, `<img>` tags, SVGs, or raw HTML markup.
  - Strip tracking query parameters (`?ref=...`) from URLs; pass only the numeric `listingId` to the LLM and reconstruct the URL locally in the extension.
  - Deduplicate extracted text lines in detail-page selection before sending.
  - Request **Structured JSON Output** (`responseMimeType: "application/json"` for Gemini; tool-use or strict JSON schema prompt for Claude) so responses are terse, deterministic, and easy to parse.

## 4. Data Schema (`chrome.storage.local`)

```typescript
export type AIProvider = 'gemini' | 'claude';

export interface AppSettings {
  activeProvider: AIProvider;
  geminiApiKey?: string;
  geminiModel: string; // default: 'gemini-3.8-flash'
  claudeApiKey?: string;
  claudeModel: string; // default: 'claude-haiku-5-5'
  activeProfileId: string;
  dimDiscardedOnPage: boolean; // default: true
}

export interface SearchProfile {
  id: string;
  name: string;
  prompt: string;
  mustHaves?: string;
  dealbreakers?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ListingRecord {
  listingId: string;
  url: string;
  title: string;
  price: string;
  location?: string;
  status: 'shortlisted' | 'discarded';
  aiSummary?: string;
  userNotes?: string;
  updatedAt: number;
}

// Keyed by profileId -> listingId -> ListingRecord
export type ProfileListingsMap = Record<string, Record<string, ListingRecord>>;
```

## 5. UI / UX Layout (Chrome Side Panel)
- **Header Bar:**
  - Active **Search Profile** dropdown switcher + `[+ New / Edit]` button.
  - Settings gear icon (API keys, provider/model toggle, DOM dimming toggle).
- **Primary Action Bar:**
  - Context-aware primary button:
    - On Marketplace feed/search: **`[ + Select Grid Area ]`**
    - On `/marketplace/item/*`: **`[ + Select Detail Text ]`** (with secondary **`[ Scan Full Description ]`** button)
- **Navigation Tabs (Scoped to Active Profile):**
  1. **Matches** (Results from the most recent scan, with Save / Discard / Open actions)
  2. **Shortlist (N)** (Saved items with AI notes & links)
  3. **Discarded (N)** (Hidden items with Restore option)