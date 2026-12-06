import { getProfileListings, getSettings, onStorageChange } from '../lib/storage';
import { anchorRect, getItemAnchors, listingIdFromHref } from './extractor';

// Dims discarded listings (and tags shortlisted ones) right in the Marketplace feed.

const STYLE_ID = 'mph-discard-styles';
const DEBOUNCE_MS = 250;

type MarkState = 'discarded' | 'saved';

let discarded = new Set<string>();
let saved = new Set<string>();
let enabled = true;
let timer: number | undefined;

const CSS = `
  a[data-mph-state] { position: relative; }
  a[data-mph-discarded="true"] { opacity: 0.35 !important; transition: opacity 120ms ease; }
  a[data-mph-discarded="true"]:hover { opacity: 0.8 !important; }
  [data-mph-badge] {
    position: absolute; top: 8px; left: 8px; z-index: 3; pointer-events: none;
    padding: 3px 8px; border-radius: 999px; color: #fff;
    font: 600 11px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif;
    box-shadow: 0 1px 3px rgba(0,0,0,0.3);
  }
  [data-mph-badge="discarded"] { background: #475569; }
  [data-mph-badge="saved"] { background: #16a34a; }
`;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  (document.head ?? document.documentElement).appendChild(style);
}

function clearMark(anchor: HTMLAnchorElement) {
  if (!anchor.hasAttribute('data-mph-state')) return;
  anchor.removeAttribute('data-mph-state');
  anchor.removeAttribute('data-mph-discarded');
  anchor.querySelectorAll(':scope > [data-mph-badge]').forEach((b) => b.remove());
}

function setMark(anchor: HTMLAnchorElement, state: MarkState, withBadge: boolean) {
  // Idempotent: never touch the DOM if nothing changed, so our own mutations
  // don't keep re-triggering the observer.
  const badge = anchor.querySelector<HTMLElement>(':scope > [data-mph-badge]');
  if (anchor.getAttribute('data-mph-state') === state && !!badge === withBadge) return;

  anchor.setAttribute('data-mph-state', state);
  if (state === 'discarded') anchor.setAttribute('data-mph-discarded', 'true');
  else anchor.removeAttribute('data-mph-discarded');

  badge?.remove();
  if (withBadge) {
    const pill = document.createElement('span');
    pill.setAttribute('data-mph-badge', state);
    pill.textContent = state === 'discarded' ? 'Discarded' : 'Shortlisted';
    anchor.appendChild(pill);
  }
}

export function applyMarks(): void {
  const anchors = getItemAnchors();
  const onMarketplace = location.pathname.startsWith('/marketplace');

  // Pick the largest anchor per listing to carry the badge (cards can have several links).
  const badgeHolder = new Map<string, { anchor: HTMLAnchorElement; area: number }>();
  const states = new Map<HTMLAnchorElement, MarkState | null>();

  for (const anchor of anchors) {
    const id = listingIdFromHref(anchor.getAttribute('href'));
    let state: MarkState | null = null;
    if (enabled && onMarketplace && id) {
      if (discarded.has(id)) state = 'discarded';
      else if (saved.has(id)) state = 'saved';
    }
    states.set(anchor, state);
    if (state && id) {
      const r = anchorRect(anchor);
      const area = r ? r.width * r.height : 0;
      const prev = badgeHolder.get(id);
      if (!prev || area > prev.area) badgeHolder.set(id, { anchor, area });
    }
  }

  const holders = new Set(Array.from(badgeHolder.values(), (v) => v.anchor));
  for (const [anchor, state] of states) {
    if (state) setMark(anchor, state, holders.has(anchor));
    else clearMark(anchor);
  }
}

async function loadState(): Promise<void> {
  const settings = await getSettings();
  enabled = settings.dimDiscardedOnPage;
  const records = Object.values(await getProfileListings(settings.activeProfileId));
  discarded = new Set(records.filter((r) => r.status === 'discarded').map((r) => r.listingId));
  saved = new Set(records.filter((r) => r.status === 'shortlisted').map((r) => r.listingId));
  applyMarks();
}

function scheduleApply() {
  window.clearTimeout(timer);
  timer = window.setTimeout(applyMarks, DEBOUNCE_MS);
}

export function initDiscardMarker(isCurrent: () => boolean): void {
  ensureStyles();
  loadState().catch(console.warn);

  // Discard / Restore / profile switch in the side panel update the page instantly.
  const unsubscribe = onStorageChange(['settings', 'listings'], () => {
    loadState().catch(console.warn);
  });

  // Facebook renders more cards as the user scrolls (and navigates as an SPA).
  const observer = new MutationObserver(() => {
    if (!isCurrent() || !chrome.runtime?.id) {
      // Superseded by a newer injection, or the extension was reloaded.
      observer.disconnect();
      try {
        unsubscribe();
      } catch {
        /* context already gone */
      }
      return;
    }
    scheduleApply();
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
