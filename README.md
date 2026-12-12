# MarketplaceHelper

A Chrome extension (Manifest V3) that helps you shop Facebook Marketplace with AI.
Drag a box over listings, and Gemini or Claude picks out the ones that match what
you're looking for. It can also analyze a single listing in depth, and it keeps a
Shortlist and a Discarded list for each search.

It uses your own API key (Gemini or Claude). There is no backend: listing text goes
straight from your browser to the AI provider you choose.

## Features

- **Side panel UI** – opens from the toolbar icon in the current tab only and stays beside that page; other tabs are left alone.
- **Grid scan** – drag a rectangle over Marketplace results (or press **Alt+S**). The
  AI returns the matches, with a confidence level, a reason, and key specs.
- **Detail analysis** – on a single listing, select the text or click
  **Full Description** to get a verdict, pros, red flags, and questions to ask the seller.
- **Search Profiles** – describe what you want, plus must-haves and dealbreakers.
  Results and lists are kept separately for each profile.
- **Shortlist & Discarded** – save listings with notes. Discarded listings are dimmed
  on the page and skipped in later scans.
- **Page layouts** – Normal, Compact, or Rows, to fit more listings on screen.

## Requirements

- Google Chrome 116 or newer (or another Chromium browser with Side Panel support)
- [Node.js](https://nodejs.org/) 20.19+ or 22.12+ with npm
- An API key for at least one provider:
  - **Gemini** – [Google AI Studio](https://aistudio.google.com/apikey) (has a free tier)
  - **Claude** – [Anthropic Console](https://console.anthropic.com/settings/keys)

## Install

1. **Clone and build**

   ```bash
   git clone https://github.com/ronbuchanan77/MarketplaceHelper.git
   cd MarketplaceHelper
   npm install
   npm run build
   ```

   This creates a `dist/` folder containing the packaged extension.

2. **Load it in Chrome**

   1. Open `chrome://extensions`.
   2. Turn on **Developer mode** (top right).
   3. Click **Load unpacked** and select the `dist/` folder.
   4. Optional: pin MarketplaceHelper from the puzzle-piece menu in the toolbar.

3. **Add your API key**

   1. Click the MarketplaceHelper icon to open the side panel.
   2. Click the gear icon, choose **Gemini** or **Claude**, and paste your key.
   3. Optionally change the model. The defaults are `gemini-2.5-flash` and `claude-haiku-4-5`.

## Usage

1. Go to [Facebook Marketplace](https://www.facebook.com/marketplace) and run a search.
2. In the side panel, choose a Search Profile, or create one with **+**.
3. Click **Select Grid Area** (or press **Alt+S**) and drag over the listings to scan.
   Press **Esc** or right-click to cancel.
4. Review the matches in the **Matches** tab. Click **Open** to view a listing, then
   **Shortlist** or **Discard** it.
5. On a listing page, click **Full Description** (or **Select Detail Text**) for a
   detailed analysis. If Facebook shows **See more**, click it first so the whole
   description gets read. Click **← Back** to return to your scan results.

To change the keyboard shortcut, go to `chrome://extensions/shortcuts`.

## Updating

After pulling changes or editing the code:

```bash
git pull
npm install
npm run build
```

Then click the reload icon on MarketplaceHelper in `chrome://extensions` and reopen
the side panel. Facebook tabs that are already open get the new version
automatically. If one doesn't, refresh it.

## Privacy

- Your API keys and lists are saved only in `chrome.storage.local` on your computer.
- Only listing text and your profile criteria are sent, and only to the AI provider
  you select. Images and URLs are not sent.
- The extension only runs on `www.facebook.com`.

## Development

```bash
npm run typecheck   # TypeScript check only
npm run build       # typecheck + build side panel/service worker + content script
```

| Path | What it is |
| --- | --- |
| `manifest.json` | MV3 manifest (copied into `dist/` at build time) |
| `src/background/` | Service worker: side panel behavior, Alt+S command |
| `src/content/` | Content script: selection overlay, DOM extraction, dimming, layouts |
| `src/lib/ai/` | Gemini and Claude clients, prompts, and JSON schemas |
| `src/lib/storage.ts` | Typed `chrome.storage.local` helpers and default profiles |
| `src/sidepanel/` | React + Tailwind side panel UI |

See [`spec.md`](spec.md) and [`claude.md`](claude.md) for the full spec and
implementation notes.

## Troubleshooting

- **Nothing happens when I select an area** – refresh the Facebook tab once after
  installing or reloading the extension.
- **"Add API key" warning** – no key is saved for the active provider. Open Settings
  (the gear icon).
- **Quota or 429 errors** – you've hit the provider's rate limit or free-tier limit.
  Wait a bit, or switch providers in Settings.
- **Layouts look wrong** – Facebook changes its markup often. Switch back to **Normal**
  and open an issue.
