import type { ScanMode, SelectionRect } from '../types';
import { anchorRect, findCardsInRect } from './extractor';

// Drag-to-select overlay. Lives in a Shadow DOM attached to <html> so Facebook's
// CSS cannot touch it, and our CSS cannot leak into the page.

const HOST_ID = 'mph-selection-overlay';
const MIN_SIZE = 6;

const STYLES = `
  :host { all: initial; }
  .layer {
    position: fixed; inset: 0; z-index: 2147483647;
    cursor: crosshair; background: rgba(15, 23, 42, 0.06);
    user-select: none; -webkit-user-select: none; touch-action: none;
  }
  .box {
    position: fixed; box-sizing: border-box; pointer-events: none;
    border: 2px solid #2563eb; background: rgba(37, 99, 235, 0.12);
  }
  .card {
    position: fixed; box-sizing: border-box; pointer-events: none;
    border: 2px solid #16a34a; border-radius: 8px; background: rgba(22, 163, 74, 0.10);
  }
  .hint {
    position: fixed; top: 16px; left: 50%; transform: translateX(-50%);
    padding: 8px 14px; border-radius: 999px; pointer-events: none;
    font: 500 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif;
    color: #fff; background: rgba(15, 23, 42, 0.88);
    box-shadow: 0 4px 16px rgba(0,0,0,0.25); white-space: nowrap;
  }
  .hint b { color: #93c5fd; font-weight: 600; }
`;

let active: { cancel: () => void } | null = null;

export function isSelecting(): boolean {
  return active !== null;
}

export function cancelSelection(): void {
  active?.cancel();
}

/** Resolves with the drawn rectangle (viewport coords) or null if cancelled. */
export function startSelection(mode: ScanMode): Promise<SelectionRect | null> {
  active?.cancel();

  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.id = HOST_ID;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>${STYLES}</style>
      <div class="layer">
        <div class="cards"></div>
        <div class="box" hidden></div>
        <div class="hint"></div>
      </div>`;
    document.documentElement.appendChild(host);

    const layer = shadow.querySelector<HTMLDivElement>('.layer')!;
    const box = shadow.querySelector<HTMLDivElement>('.box')!;
    const cardsLayer = shadow.querySelector<HTMLDivElement>('.cards')!;
    const hint = shadow.querySelector<HTMLDivElement>('.hint')!;

    const baseHint =
      mode === 'grid'
        ? 'Drag over the listings to scan · <b>Esc</b> or right-click to cancel'
        : 'Drag over the description / specs to analyze · <b>Esc</b> to cancel';
    hint.innerHTML = baseHint;

    let start: { x: number; y: number } | null = null;
    let current: SelectionRect | null = null;
    let frame = 0;

    const rectFrom = (x: number, y: number): SelectionRect => ({
      left: Math.min(start!.x, x),
      top: Math.min(start!.y, y),
      right: Math.max(start!.x, x),
      bottom: Math.max(start!.y, y),
    });

    const renderHighlights = () => {
      frame = 0;
      if (!current || mode !== 'grid') return;
      const cards = findCardsInRect(current);
      const frag = document.createDocumentFragment();
      for (const anchor of cards.values()) {
        const r = anchorRect(anchor);
        if (!r) continue;
        const el = document.createElement('div');
        el.className = 'card';
        Object.assign(el.style, {
          left: `${r.left}px`,
          top: `${r.top}px`,
          width: `${r.width}px`,
          height: `${r.height}px`,
        });
        frag.appendChild(el);
      }
      cardsLayer.replaceChildren(frag);
      hint.innerHTML = `<b>${cards.size}</b> listing${cards.size === 1 ? '' : 's'} selected · release to scan`;
    };

    const finish = (result: SelectionRect | null) => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey, true);
      host.remove();
      active = null;
      resolve(result);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      }
    };

    layer.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      layer.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY };
      current = rectFrom(e.clientX, e.clientY);
      box.hidden = false;
    });

    layer.addEventListener('pointermove', (e) => {
      if (!start) return;
      current = rectFrom(e.clientX, e.clientY);
      Object.assign(box.style, {
        left: `${current.left}px`,
        top: `${current.top}px`,
        width: `${current.right - current.left}px`,
        height: `${current.bottom - current.top}px`,
      });
      if (!frame) frame = requestAnimationFrame(renderHighlights);
    });

    layer.addEventListener('pointerup', (e) => {
      if (!start || e.button !== 0) return;
      const rect = rectFrom(e.clientX, e.clientY);
      start = null;
      if (rect.right - rect.left < MIN_SIZE || rect.bottom - rect.top < MIN_SIZE) {
        // A click without a drag: reset and let the user try again.
        box.hidden = true;
        cardsLayer.replaceChildren();
        hint.innerHTML = baseHint;
        return;
      }
      finish(rect);
    });

    layer.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      finish(null);
    });

    // Let the user scroll the page to reach more listings before dragging.
    layer.addEventListener(
      'wheel',
      (e) => {
        if (start) return;
        window.scrollBy({ left: e.deltaX, top: e.deltaY });
      },
      { passive: true },
    );

    window.addEventListener('keydown', onKey, true);
    active = { cancel: () => finish(null) };
  });
}
