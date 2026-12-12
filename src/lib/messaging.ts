import type { DetailExtraction, ListingRecord, PageType, ScanCandidate, ScanMode } from '../types';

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

// ---------- Content script -> service worker ----------

/**
 * Discard / Restore clicked on a card in the page. The page script runs in
 * Facebook's origin, where the storage lock can't reach the side panel, so the
 * service worker does the write under the lock.
 */
export type ToWorkerMessage =
  | { type: 'PAGE_LISTING_ACTION'; action: 'discard'; profileId: string; record: ListingRecord }
  | { type: 'PAGE_LISTING_ACTION'; action: 'restore'; profileId: string; listingId: string };

export interface WorkerActionResponse {
  ok: boolean;
  error?: string;
}

export function isToWorkerMessage(msg: unknown): msg is ToWorkerMessage {
  return (msg as { type?: string } | null)?.type === 'PAGE_LISTING_ACTION';
}

export async function sendToWorker(message: ToWorkerMessage): Promise<void> {
  const res = (await chrome.runtime.sendMessage(message)) as WorkerActionResponse | undefined;
  if (!res?.ok) throw new Error(res?.error ?? 'MarketplaceHelper: the background worker did not answer.');
}

// ---------- Side panel lifetime ----------

/**
 * Name of the port each open side panel keeps connected to the service worker.
 * The port disconnects when the panel closes, which is how the worker knows.
 */
export const SIDE_PANEL_PORT = 'mph-sidepanel';

/**
 * Keeps a port open to the service worker for as long as this panel is open.
 * If the worker is shut down while idle the port drops, so reconnect: that wakes
 * the worker and lets it see the panel close later.
 */
export function connectSidePanelPort(): void {
  const port = chrome.runtime.connect({ name: SIDE_PANEL_PORT });
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    setTimeout(connectSidePanelPort, 100);
  });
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
