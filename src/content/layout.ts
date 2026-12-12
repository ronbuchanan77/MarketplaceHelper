import { getSettings, onStorageChange } from '../lib/storage';
import type { PageLayout } from '../types';
import { getItemAnchors, ITEM_LINK_SELECTOR } from './extractor';

// Denser Marketplace layouts ("Compact" grid and "Rows" list) so more listings fit
// on screen. Facebook's class names are randomized, so instead of targeting them we
// find the structure from the listing links and tag it with data attributes:
//
//   [data-mph-grid]   the container whose children are the listing cells
//   [data-mph-cell]   one listing cell (child of the grid)
//   [data-mph-body]   element inside the card that holds the thumbnail + text side by side
//   [data-mph-thumb]  the thumbnail branch of the card body
//
// The stylesheet only applies while <html data-mph-layout="compact|rows"> is set,
// so switching back to "Normal" restores Facebook's own layout instantly.

const STYLE_ID = 'mph-layout-styles';
const DEBOUNCE_MS = 250;
const MAX_CELL_DEPTH = 12;

const CSS = `
html[data-mph-layout] [data-mph-grid] {
  display: flex !important; flex-wrap: wrap !important;
  gap: 0 !important; justify-content: flex-start !important;
}
html[data-mph-layout] [data-mph-cell] {
  box-sizing: border-box !important; min-width: 0 !important; margin: 0 !important;
}
html[data-mph-layout] [data-mph-thumb] {
  position: relative !important; overflow: hidden !important;
  min-height: 0 !important; padding: 0 !important; margin: 0 !important;
}
/* Collapse Facebook's aspect-ratio wrappers inside the thumbnail. */
html[data-mph-layout] [data-mph-thumb] div {
  height: 100% !important; padding-top: 0 !important; padding-bottom: 0 !important;
}
html[data-mph-layout] [data-mph-thumb] img {
  width: 100% !important; height: 100% !important; object-fit: cover !important;
}
html[data-mph-layout] [data-mph-body] > :not([data-mph-thumb]):not([data-mph-note]) {
  margin-top: 0 !important; padding-top: 2px !important; padding-bottom: 0 !important;
}
html[data-mph-layout] [data-mph-cell] ${ITEM_LINK_SELECTOR} span {
  line-height: 1.25 !important;
}

/* ---- Compact grid: narrower cells, shorter thumbnails, tighter text ---- */
html[data-mph-layout="compact"] [data-mph-cell] {
  flex: 1 1 150px !important; width: auto !important; max-width: 200px !important;
  padding: 3px !important;
}
html[data-mph-layout="compact"] [data-mph-thumb] {
  height: 110px !important; max-height: 110px !important; width: 100% !important;
  border-radius: 6px !important;
}
html[data-mph-layout="compact"] [data-mph-cell] ${ITEM_LINK_SELECTOR} span {
  font-size: 12px !important;
}

/* ---- Rows: compact list rows with a small thumbnail on the left. On wide
   screens rows flow into several columns so no width is wasted. ---- */
html[data-mph-layout="rows"] [data-mph-cell] {
  flex: 1 1 320px !important; width: auto !important; max-width: 560px !important;
  padding: 3px 6px !important; border-bottom: 1px solid rgba(127, 127, 127, 0.18) !important;
}
html[data-mph-layout="rows"] [data-mph-body] {
  display: flex !important; flex-direction: row !important;
  align-items: center !important; gap: 10px !important;
}
/* The match / not-a-match note sits on its own line, under the text column. */
html[data-mph-layout="rows"] a[data-mph-body] { flex-wrap: wrap !important; }
html[data-mph-layout="rows"] [data-mph-note] {
  margin-left: 66px !important; flex: 1 1 calc(100% - 76px) !important;
}
html[data-mph-layout="rows"] [data-mph-thumb] {
  flex: 0 0 56px !important; width: 56px !important; height: 56px !important;
  max-height: 56px !important; border-radius: 6px !important;
}
html[data-mph-layout="rows"] [data-mph-body] > :not([data-mph-thumb]):not([data-mph-note]) {
  flex: 1 1 auto !important; min-width: 0 !important; padding: 0 !important;
}
html[data-mph-layout="rows"] [data-mph-cell] ${ITEM_LINK_SELECTOR} span {
  font-size: 13px !important;
}
`;

let layout: PageLayout = 'normal';
let timer: number | undefined;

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

function containsItem(el: Element): boolean {
  return el.matches(ITEM_LINK_SELECTOR) || !!el.querySelector(ITEM_LINK_SELECTOR);
}

/** Walks up from a card link to the cell that sits in a list of sibling cells. */
function tagCell(anchor: HTMLAnchorElement) {
  let el: Element = anchor;
  for (let depth = 0; depth < MAX_CELL_DEPTH && el.parentElement; depth++) {
    const parent: HTMLElement = el.parentElement;
    let siblingsWithItems = 0;
    for (const child of parent.children) {
      if (containsItem(child) && ++siblingsWithItems >= 2) break;
    }
    if (siblingsWithItems >= 2) {
      el.setAttribute('data-mph-cell', '');
      parent.setAttribute('data-mph-grid', '');
      return;
    }
    el = parent;
  }
}

/**
 * Finds the thumbnail branch and the element that holds it next to the text.
 * Returns false if the card has no image yet (Facebook lazy-renders them), so it
 * is retried on the next pass.
 */
function tagThumb(anchor: HTMLAnchorElement): boolean {
  const img = anchor.querySelector('img');
  if (!img) return false;
  const ir = img.getBoundingClientRect();
  // Text that sits below/beside the image is the card text. Text overlaid on the
  // image (e.g. Facebook's "Just listed" badge) belongs to the thumbnail.
  const outsideImage = (c: Element) => {
    const r = c.getBoundingClientRect();
    return r.top >= ir.bottom - 4 || r.left >= ir.right - 4 || r.bottom <= ir.top + 4;
  };
  let el: Element = img;
  while (el.parentElement && el.parentElement !== anchor) {
    const parent: Element = el.parentElement;
    const hasTextSibling = Array.from(parent.children).some(
      (c) => c !== el && !c.contains(img) && (c as HTMLElement).innerText?.trim() && outsideImage(c),
    );
    if (hasTextSibling) {
      el.setAttribute('data-mph-thumb', '');
      parent.setAttribute('data-mph-body', '');
      return true;
    }
    el = parent;
  }
  // The anchor itself holds image + text.
  if (el !== img) {
    el.setAttribute('data-mph-thumb', '');
    anchor.setAttribute('data-mph-body', '');
    return true;
  }
  return false;
}

export function applyLayout(): void {
  const root = document.documentElement;
  const active = layout !== 'normal' && location.pathname.startsWith('/marketplace');
  if (!active) {
    if (root.hasAttribute('data-mph-layout')) root.removeAttribute('data-mph-layout');
    return;
  }
  if (root.getAttribute('data-mph-layout') !== layout) root.setAttribute('data-mph-layout', layout);

  for (const anchor of getItemAnchors()) {
    // Tag each card once it is fully rendered; Facebook re-creates cards it
    // re-renders, which get tagged anew.
    if (anchor.hasAttribute('data-mph-tagged')) continue;
    if (!anchor.closest('[data-mph-cell]')) tagCell(anchor);
    if (tagThumb(anchor)) anchor.setAttribute('data-mph-tagged', '');
  }
}

async function loadLayout() {
  layout = (await getSettings()).pageLayout ?? 'normal';
  applyLayout();
}

export function initLayout(isCurrent: () => boolean): void {
  ensureStyles();
  loadLayout().catch(console.warn);
  const unsubscribe = onStorageChange(['settings'], () => {
    loadLayout().catch(console.warn);
  });

  const observer = new MutationObserver(() => {
    if (!isCurrent() || !chrome.runtime?.id) {
      observer.disconnect();
      try {
        unsubscribe();
      } catch {
        /* context already gone */
      }
      return;
    }
    if (layout === 'normal') return;
    window.clearTimeout(timer);
    timer = window.setTimeout(applyLayout, DEBOUNCE_MS);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
