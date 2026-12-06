import type { DetailExtraction, ScanCandidate, SelectionRect } from '../types';

// Facebook uses randomized utility class names: everything here relies on
// stable URL patterns, ARIA roles and visible text only.

export const ITEM_LINK_SELECTOR = 'a[href*="/marketplace/item/"]';
const LISTING_ID_RE = /\/marketplace\/item\/(\d+)/;
const PRICE_RE = /^([A-Z]{0,3}\$|€|£)\s?[\d,]+/;
const FREE_RE = /^free$/i;
const LOCATION_HINT_RE = /,|\bwithin\b|\b\d+\s?(km|mi)\b/i;
const MILEAGE_RE = /^[\d.,]+\s?K?\s?(km|mi|miles)$/i;
/** Badge-like lines Facebook prepends to some cards. */
const NOISE_LINE_RE = /^(just listed|partner listing|sponsored|shipping available|ships to you|pending|sold)$/i;

const MAX_DETAIL_CHARS = 20_000;

export function listingIdFromHref(href: string | null | undefined): string | null {
  return href?.match(LISTING_ID_RE)?.[1] ?? null;
}

export function canonicalItemUrl(listingId: string): string {
  return `https://www.facebook.com/marketplace/item/${listingId}/`;
}

export function rectsIntersect(a: SelectionRect, b: SelectionRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** Visible box of a card anchor (some anchors are display:contents and report 0x0). */
export function anchorRect(anchor: Element): DOMRect | null {
  const r = anchor.getBoundingClientRect();
  if (r.width > 0 && r.height > 0) return r;
  const child = anchor.firstElementChild?.getBoundingClientRect();
  return child && child.width > 0 && child.height > 0 ? child : null;
}

export function getItemAnchors(root: ParentNode = document): HTMLAnchorElement[] {
  return Array.from(root.querySelectorAll<HTMLAnchorElement>(ITEM_LINK_SELECTOR));
}

/**
 * Returns one anchor per listingId whose box intersects the rect. When a card has
 * several links to the same item, the one with the most text is kept.
 */
export function findCardsInRect(rect: SelectionRect): Map<string, HTMLAnchorElement> {
  const byId = new Map<string, HTMLAnchorElement>();
  for (const anchor of getItemAnchors()) {
    const id = listingIdFromHref(anchor.getAttribute('href'));
    if (!id) continue;
    const box = anchorRect(anchor);
    if (!box || !rectsIntersect(rect, box)) continue;
    const prev = byId.get(id);
    if (!prev || anchor.innerText.length > prev.innerText.length) byId.set(id, anchor);
  }
  return byId;
}

export function cardLines(anchor: HTMLElement): string[] {
  const lines = anchor.innerText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  // Drop our own "Discarded"/"Shortlisted" pill (added by discardMarker) from the card text.
  const badge = anchor.querySelector(':scope > [data-mph-badge]')?.textContent?.trim();
  if (badge) {
    const i = lines.lastIndexOf(badge);
    if (i >= 0) lines.splice(i, 1);
  }
  return lines;
}

export function parseCardLines(lines: string[]): {
  title: string;
  price: string;
  originalPrice?: string;
  location?: string;
} {
  const priceLines: string[] = [];
  const rest: string[] = [];
  for (const line of lines) {
    if (PRICE_RE.test(line) || FREE_RE.test(line)) priceLines.push(line);
    else if (!NOISE_LINE_RE.test(line)) rest.push(line);
  }

  // Location usually comes last ("Ottawa, ON" / "Within 20 km"). Vehicle cards add a
  // mileage line ("120K km") after it, which must not be mistaken for the location.
  let location: string | undefined;
  const candidates = rest.filter((l) => !MILEAGE_RE.test(l));
  let locIdx = -1;
  for (let i = rest.length - 1; i >= 0; i--) {
    if (!MILEAGE_RE.test(rest[i]) && LOCATION_HINT_RE.test(rest[i])) {
      locIdx = i;
      break;
    }
  }
  if (locIdx === -1 && candidates.length >= 2) {
    locIdx = rest.lastIndexOf(candidates[candidates.length - 1]);
  }
  if (locIdx >= 0 && rest.length >= 2) {
    location = rest[locIdx];
    rest.splice(locIdx, 1);
  }

  // Title: the longest remaining line (titles beat short tags like "2 days ago").
  const title = rest.reduce((best, l) => (l.length > best.length ? l : best), '');

  return {
    title: title || lines[0] || '',
    price: priceLines[0] ?? '',
    originalPrice: priceLines[1],
    location,
  };
}

export function extractGridCandidates(rect: SelectionRect): ScanCandidate[] {
  const out: ScanCandidate[] = [];
  for (const [listingId, anchor] of findCardsInRect(rect)) {
    const lines = cardLines(anchor);
    if (!lines.length) continue;
    const parsed = parseCardLines(lines);
    out.push({
      listingId,
      url: canonicalItemUrl(listingId),
      ...parsed,
      rawLines: lines.join(' | '),
    });
  }
  return out;
}

// ---------- Detail page ----------

const SKIP_TEXT_SELECTOR = [
  'script',
  'style',
  'noscript',
  'svg',
  '[aria-hidden="true"]',
  '[role="navigation"]',
  '[role="banner"]',
  'nav',
  'header',
  '[data-mph-badge]',
].join(',');

/**
 * The element that holds the listing: Facebook opens items either as a full page
 * (role=main) or as a modal over the feed (role=dialog).
 */
export function detailRoot(): HTMLElement {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter(
    (d) => d.querySelector('h1') && d.getBoundingClientRect().width > 0,
  );
  return (
    dialogs[dialogs.length - 1] ??
    document.querySelector<HTMLElement>('[role="main"]') ??
    document.body
  );
}

/**
 * Collects visible leaf text inside `root`, optionally restricted to text whose
 * parent element intersects `rect`. Consecutive duplicates are dropped.
 */
export function extractVisibleText(root: HTMLElement, rect: SelectionRect | null): string[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const text = node.textContent?.trim();
      if (!text) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent || parent.closest(SKIP_TEXT_SELECTOR)) return NodeFilter.FILTER_REJECT;
      const box = parent.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return NodeFilter.FILTER_REJECT;
      if (rect && !rectsIntersect(rect, box)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const lines: string[] = [];
  const seenLong = new Set<string>();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text || text === lines[lines.length - 1]) continue;
    // Long repeated blocks (e.g. description shown twice) are dropped entirely.
    if (text.length > 40) {
      if (seenLong.has(text)) continue;
      seenLong.add(text);
    }
    lines.push(text);
  }
  return lines;
}

function firstPriceIn(root: HTMLElement): string {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent?.trim() ?? '';
    if (t.length < 20 && (PRICE_RE.test(t) || FREE_RE.test(t))) return t;
  }
  return '';
}

export function getDetailContext(): Omit<DetailExtraction, 'text' | 'truncated'> {
  const listingId = listingIdFromHref(location.pathname) ?? '';
  const root = detailRoot();
  const title =
    root.querySelector('h1')?.innerText.trim() ||
    document.title.replace(/\s*\|\s*Facebook\s*$/i, '').replace(/^Marketplace\s*[–-]\s*/i, '');
  return {
    listingId,
    url: listingId ? canonicalItemUrl(listingId) : location.href.split('?')[0],
    title,
    price: firstPriceIn(root),
  };
}

export function extractDetail(rect: SelectionRect | null): DetailExtraction {
  const ctx = getDetailContext();
  let text = extractVisibleText(detailRoot(), rect).join('\n');
  const truncated = text.length > MAX_DETAIL_CHARS;
  if (truncated) text = text.slice(0, MAX_DETAIL_CHARS);
  return { ...ctx, text, truncated };
}
