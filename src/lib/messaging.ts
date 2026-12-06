import type { DetailExtraction, PageType, ScanCandidate, ScanMode } from '../types';

// ---------- Side panel / service worker -> content script ----------

export type ToContentMessage =
  | { type: 'PING' }
  | { type: 'START_SELECTION'; mode: ScanMode }
  | { type: 'SCAN_FULL_DETAIL' }
  | { type: 'OPEN_LISTING'; listingId: string };

export interface PingResponse {
  ok: true;
}
export interface StartSelectionResponse {
  ok: boolean;
  error?: string;
}
/** ok=false means the card is not on the page; the caller navigates by URL instead. */
export interface OpenListingResponse {
  ok: boolean;
}
export interface FullDetailResponse {
  ok: boolean;
  error?: string;
  detail?: DetailExtraction;
}

// ---------- Content script -> extension pages (broadcast) ----------

export type FromContentMessage =
  | { type: 'SELECTION_STATE'; state: 'started' | 'cancelled' }
  | { type: 'GRID_RESULT'; candidates: ScanCandidate[] }
  | { type: 'DETAIL_RESULT'; detail: DetailExtraction }
  | { type: 'EXTRACTION_ERROR'; error: string };

export function broadcast(message: FromContentMessage): void {
  // No receiver (side panel closed) is not an error worth surfacing.
  chrome.runtime.sendMessage(message).catch(() => undefined);
}

export function isFromContentMessage(msg: unknown): msg is FromContentMessage {
  const t = (msg as { type?: string } | null)?.type;
  return (
    t === 'SELECTION_STATE' ||
    t === 'GRID_RESULT' ||
    t === 'DETAIL_RESULT' ||
    t === 'EXTRACTION_ERROR'
  );
}

// ---------- Helpers ----------

export function pageTypeFromUrl(url: string | undefined): PageType {
  if (!url) return 'other';
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'other';
  }
  if (!/(^|\.)facebook\.com$/.test(u.hostname)) return 'other';
  if (/^\/marketplace\/item\/\d+/.test(u.pathname)) return 'detail';
  if (u.pathname.startsWith('/marketplace')) return 'grid';
  return 'other';
}

/**
 * Sends a message to the content script in a tab. If the script is not there yet
 * (tab opened before install/reload), injects it once and retries.
 */
export async function sendToTab<R>(tabId: number, message: ToContentMessage): Promise<R> {
  try {
    return (await chrome.tabs.sendMessage(tabId, message)) as R;
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    return (await chrome.tabs.sendMessage(tabId, message)) as R;
  }
}
