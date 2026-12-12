import {
  getKey,
  getProfileListings,
  getSettings,
  normalizePageMark,
  onStorageChange,
} from '../lib/storage';
import { sendToWorker } from '../lib/messaging';
import {
  anchorRect,
  canonicalItemUrl,
  cardLines,
  getItemAnchors,
  listingIdFromHref,
  parseCardLines,
} from './extractor';

// Marks listings right in the Marketplace feed: dims discarded ones, tags shortlisted
// ones, and marks matches / non-matches from every grid scan since the last Clear.

const STYLE_ID = 'mph-discard-styles';
const DEBOUNCE_MS = 250;

type MarkState = 'discarded' | 'saved' | 'match' | 'rejected';

type MarkAction = 'discard' | 'restore';

interface Mark {
  state: MarkState;
  label: string;
  /** The AI's reason, shown after the label. */
  tip?: string;
  /** One-click button on the note. */
  action?: MarkAction;
}

let discarded = new Set<string>();
let saved = new Set<string>();
/** The active profile's page marks, built up across grid scans until cleared. */
let matched = new Map<string, string>();
let activeProfileId = '';
/** Rejected listing id -> the AI's reason. */
let rejected = new Map<string, string>();
let enabled = true;
let timer: number | undefined;

// Each marked card gets a small note line under its text, with a one-click
// Discard (or Restore) button. The note's words come
// from CSS generated content (attr()), so they never become text nodes: card text
// extraction (innerText / TreeWalker) never sends our own labels to the AI.
const CSS = `
  a[data-mph-state="discarded"] > :not([data-mph-note]) { opacity: 0.35 !important; transition: opacity 120ms ease; }
  a[data-mph-state="rejected"] > :not([data-mph-note]) { opacity: 0.35 !important; transition: opacity 120ms ease; }
  a[data-mph-state="discarded"]:hover > :not([data-mph-note]),
  a[data-mph-state="rejected"]:hover > :not([data-mph-note]) { opacity: 0.9 !important; }
  a[data-mph-outline="match"] {
    outline: 3px solid #22a559 !important; outline-offset: 3px; border-radius: 8px;
  }
  [data-mph-note] {
    display: flex !important; align-items: flex-start; gap: 6px;
    box-sizing: border-box; margin: 4px 0 2px; padding: 2px 3px 2px 6px;
    border-left: 3px solid currentColor; border-radius: 4px;
    font: 400 12px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
    white-space: normal; text-align: left; text-decoration: none !important;
  }
  [data-mph-text] {
    flex: 1 1 auto; min-width: 0; overflow: hidden;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
  }
  [data-mph-text]::before { content: attr(data-label); font-weight: 700; }
  [data-mph-text]:not([data-reason=""])::after { content: " \\2014  " attr(data-reason); }
  [data-mph-act] {
    flex: 0 0 auto; align-self: center; cursor: pointer; user-select: none;
    padding: 1px 8px; border: 1px solid currentColor; border-radius: 999px;
    color: #8b95a5; font: 600 11px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  [data-mph-act]:hover, [data-mph-act]:focus-visible { color: #fff; background: #64748b; border-color: #64748b; outline: none; }
  [data-mph-act]::before { content: attr(data-label); }
  /* Mid-tone colours that read on both Facebook's light and dark themes. */
  [data-mph-note="match"] { color: #22a559; background: rgba(34, 165, 89, 0.14); }
  /* "Not Matched" looks exactly like "Discarded". */
  [data-mph-note="rejected"], [data-mph-note="discarded"] { color: #8b95a5; background: rgba(139, 149, 165, 0.16); }
  [data-mph-note="saved"] { color: #22a559; background: rgba(34, 165, 89, 0.14); }
`;

function ensureStyles() {
  // After an extension reload the page still holds the previous version's
  // stylesheet; replace its rules rather than keeping stale ones.
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    (document.head ?? document.documentElement).appendChild(style);
  }
  if (style.textContent !== CSS) style.textContent = CSS;
}

function clearMark(anchor: HTMLAnchorElement) {
  if (!anchor.hasAttribute('data-mph-state')) return;
  anchor.removeAttribute('data-mph-state');
  anchor.removeAttribute('data-mph-discarded');
  anchor.removeAttribute('data-mph-outline');
  anchor.querySelectorAll(':scope > [data-mph-note]').forEach((n) => n.remove());
}

function setMark(anchor: HTMLAnchorElement, mark: Mark, withNote: boolean) {
  const { state, label, tip = '', action } = mark;
  const key = [state, label, tip, action ?? ''].join('\u0001');
  // Idempotent: never touch the DOM if nothing changed, so our own mutations
  // don't keep re-triggering the observer.
  const note = anchor.querySelector<HTMLElement>(':scope > [data-mph-note]');
  const noteOk = withNote
    ? note?.getAttribute('data-key') === key && note === anchor.lastElementChild
    : !note;
  if (anchor.getAttribute('data-mph-state') === state && noteOk) return;

  anchor.setAttribute('data-mph-state', state);
  if (state === 'discarded') anchor.setAttribute('data-mph-discarded', 'true');
  else anchor.removeAttribute('data-mph-discarded');
  // Outline only the note-holding (largest) link so a card gets one ring.
  if (state === 'match' && withNote) anchor.setAttribute('data-mph-outline', 'match');
  else anchor.removeAttribute('data-mph-outline');

  note?.remove();
  if (!withNote) return;
  const el = document.createElement('div');
  el.setAttribute('data-mph-note', state);
  el.setAttribute('data-key', key);
  const text = document.createElement('span');
  text.setAttribute('data-mph-text', '');
  text.setAttribute('data-label', label);
  text.setAttribute('data-reason', tip);
  text.setAttribute('role', 'note');
  text.setAttribute('aria-label', tip ? `${label}: ${tip}` : label);
  if (tip) text.title = tip;
  el.appendChild(text);
  if (action) el.appendChild(actionButton(anchor, action));
  anchor.appendChild(el);
}

/**
 * The Discard / Restore button. It lives inside the card's link, so it must stop
 * the click from opening the listing (and from reaching Facebook's handlers).
 */
function actionButton(anchor: HTMLAnchorElement, action: MarkAction): HTMLElement {
  const btn = document.createElement('span');
  const label = action === 'discard' ? 'Discard' : 'Restore';
  btn.setAttribute('data-mph-act', action);
  btn.setAttribute('data-label', label);
  btn.setAttribute('role', 'button');
  btn.setAttribute('tabindex', '0');
  btn.setAttribute('aria-label', `${label} this listing`);
  btn.title = action === 'discard' ? 'Discard this listing (undo with Restore)' : 'Restore this listing';
  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    btn.addEventListener(type, (e) => e.stopPropagation());
  }
  // A middle click would otherwise open the listing in a new tab (the link's default).
  btn.addEventListener('auxclick', swallow);
  btn.addEventListener('click', (e) => {
    swallow(e);
    runAction(anchor, action).catch(console.warn);
  });
  btn.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    swallow(e);
    runAction(anchor, action).catch(console.warn);
  });
  return btn;
}

async function runAction(anchor: HTMLAnchorElement, action: MarkAction): Promise<void> {
  const id = listingIdFromHref(anchor.getAttribute('href'));
  if (!id || !activeProfileId) return;
  // The storage change re-runs loadState, which re-marks the card.
  if (action === 'restore') {
    return sendToWorker({ type: 'PAGE_LISTING_ACTION', action, profileId: activeProfileId, listingId: id });
  }
  const { title, price, location: place } = parseCardLines(cardLines(anchor));
  const matchReason = matched.get(id);
  const rejectReason = rejected.get(id);
  const aiSummary =
    matchReason !== undefined
      ? `Matched${matchReason ? `: ${matchReason}` : ''}`
      : rejectReason
        ? `Not matched: ${rejectReason}`
        : undefined;
  await sendToWorker({
    type: 'PAGE_LISTING_ACTION',
    action,
    profileId: activeProfileId,
    record: {
      listingId: id,
      url: canonicalItemUrl(id),
      title,
      price,
      location: place,
      status: 'discarded',
      aiSummary,
      updatedAt: Date.now(),
    },
  });
}

function markFor(id: string): Mark | null {
  // Your own decisions win over the AI's verdict.
  if (discarded.has(id)) return { state: 'discarded', label: 'Discarded', action: 'restore' };
  if (saved.has(id)) return { state: 'saved', label: '\u2605 Shortlisted' };
  if (matched.has(id)) return { state: 'match', label: 'Matched', action: 'discard' };
  const reason = rejected.get(id);
  if (reason !== undefined) return { state: 'rejected', label: 'Not Matched', tip: reason, action: 'discard' };
  return null;
}

export function applyMarks(): void {
  const anchors = getItemAnchors();
  const onMarketplace = location.pathname.startsWith('/marketplace');

  // Pick the largest anchor per listing to carry the note (cards can have several links).
  const badgeHolder = new Map<string, { anchor: HTMLAnchorElement; area: number }>();
  const states = new Map<HTMLAnchorElement, Mark | null>();

  for (const anchor of anchors) {
    const id = listingIdFromHref(anchor.getAttribute('href'));
    const state = enabled && onMarketplace && id ? markFor(id) : null;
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

/** Bumped per loadState call, so a slower, older load never overwrites a newer one. */
let loadGeneration = 0;

async function loadState(): Promise<void> {
  const generation = ++loadGeneration;
  const settings = await getSettings();
  const records = Object.values(await getProfileListings(settings.activeProfileId));
  const stored = (await getKey('pageMarks'))?.[settings.activeProfileId] ?? {};
  if (generation !== loadGeneration) return;
  enabled = settings.dimDiscardedOnPage;
  discarded = new Set(records.filter((r) => r.status === 'discarded').map((r) => r.listingId));
  saved = new Set(records.filter((r) => r.status === 'shortlisted').map((r) => r.listingId));
  const marks = Object.entries(stored).map(([id, v]) => [id, normalizePageMark(v)] as const);
  activeProfileId = settings.activeProfileId;
  matched = new Map(
    marks.filter(([, m]) => m.verdict === 'match').map(([id, m]) => [id, m.reason ?? '']),
  );
  rejected = new Map(
    marks.filter(([, m]) => m.verdict === 'rejected').map(([id, m]) => [id, m.reason ?? '']),
  );
  applyMarks();
}

function scheduleApply() {
  window.clearTimeout(timer);
  timer = window.setTimeout(applyMarks, DEBOUNCE_MS);
}

export function initDiscardMarker(isCurrent: () => boolean): void {
  ensureStyles();
  loadState().catch(console.warn);

  // Discard / Restore / new scan / profile switch in the side panel update the page instantly.
  const unsubscribe = onStorageChange(['settings', 'listings', 'pageMarks'], () => {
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
