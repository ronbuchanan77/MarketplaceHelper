import {
  broadcast,
  type FullDetailResponse,
  type OpenListingResponse,
  type PingResponse,
  type StartSelectionResponse,
  type ToContentMessage,
} from '../lib/messaging';
import type { ScanMode } from '../types';
import { initDiscardMarker } from './discardMarker';
import { initLayout } from './layout';
import {
  anchorRect,
  extractDetail,
  extractGridCandidates,
  getItemAnchors,
  listingIdFromHref,
} from './extractor';
import { isSelecting, startSelection } from './overlay';

declare global {
  interface Window {
    __marketplaceHelperToken?: string;
  }
}

// A fresh token per injection. After the extension is reloaded, the old content
// script's context is dead; the newly injected one takes over and the old
// instance's observers stop as soon as they see a different token.
const TOKEN = Math.random().toString(36).slice(2);
const isCurrentInstance = () => window.__marketplaceHelperToken === TOKEN;

/**
 * Opens a listing the way a user click would, so Facebook navigates inside its
 * own app and the browser Back button returns to the feed at the same scroll position.
 */
function clickListing(listingId: string): boolean {
  const anchors = getItemAnchors().filter(
    (a) => listingIdFromHref(a.getAttribute('href')) === listingId && anchorRect(a),
  );
  const anchor = anchors[0];
  if (!anchor) return false;
  anchor.click();
  return true;
}

async function runSelection(mode: ScanMode) {
  broadcast({ type: 'SELECTION_STATE', state: 'started' });
  const rect = await startSelection(mode);
  if (!rect) {
    broadcast({ type: 'SELECTION_STATE', state: 'cancelled' });
    return;
  }
  try {
    if (mode === 'grid') {
      broadcast({ type: 'GRID_RESULT', candidates: extractGridCandidates(rect) });
    } else {
      broadcast({ type: 'DETAIL_RESULT', detail: extractDetail(rect) });
    }
  } catch (err) {
    broadcast({ type: 'EXTRACTION_ERROR', error: String(err) });
  }
}

function init() {
  chrome.runtime.onMessage.addListener((message: ToContentMessage, _sender, sendResponse) => {
    switch (message?.type) {
      case 'PING':
        sendResponse({ ok: true } satisfies PingResponse);
        return;
      case 'START_SELECTION':
        if (isSelecting()) {
          sendResponse({ ok: true } satisfies StartSelectionResponse);
          return;
        }
        runSelection(message.mode);
        sendResponse({ ok: true } satisfies StartSelectionResponse);
        return;
      case 'OPEN_LISTING':
        sendResponse({ ok: clickListing(message.listingId) } satisfies OpenListingResponse);
        return;
      case 'SCAN_FULL_DETAIL':
        try {
          sendResponse({ ok: true, detail: extractDetail(null) } satisfies FullDetailResponse);
        } catch (err) {
          sendResponse({ ok: false, error: String(err) } satisfies FullDetailResponse);
        }
        return;
    }
  });

  initDiscardMarker(isCurrentInstance);
  initLayout(isCurrentInstance);
}

window.__marketplaceHelperToken = TOKEN;
init();
