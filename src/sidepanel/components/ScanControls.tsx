import {
  AlertCircle,
  FileText,
  Info,
  KeyRound,
  LayoutGrid,
  LayoutList,
  Loader2,
  MousePointerSquareDashed,
  Rows3,
  Eraser,
  Store,
  X,
} from 'lucide-react';
import type { PageLayout, PageType } from '../../types';
import { primaryButton, secondaryButton } from './Modal';

export type ScanStatus =
  | { state: 'idle' }
  | { state: 'selecting' }
  | { state: 'analyzing'; label: string }
  | { state: 'error'; message: string }
  | { state: 'info'; message: string };

interface Props {
  pageType: PageType;
  status: ScanStatus;
  providerLabel: string;
  hasApiKey: boolean;
  pageLayout: PageLayout;
  onLayoutChange: (layout: PageLayout) => void;
  onSelectGrid: () => void;
  onSelectDetail: () => void;
  onScanFullDetail: () => void;
  onOpenMarketplace: () => void;
  onOpenSettings: () => void;
  onDismiss: () => void;
  /** Listings currently marked Matched / Not Matched on the page (all scans since the last Clear). */
  pageMarkCounts: { matched: number; notMatched: number };
  onClearMarks: () => void;
}

export default function ScanControls({
  pageType,
  status,
  providerLabel,
  hasApiKey,
  pageLayout,
  onLayoutChange,
  onSelectGrid,
  onSelectDetail,
  onScanFullDetail,
  onOpenMarketplace,
  onOpenSettings,
  onDismiss,
  pageMarkCounts,
  onClearMarks,
}: Props) {
  const busy = status.state === 'selecting' || status.state === 'analyzing';

  return (
    <section className="space-y-2 border-b border-slate-200 bg-white px-3 py-3">
      {pageType === 'other' ? (
        <div className="space-y-2">
          <p className="text-sm text-slate-600">
            Open Facebook Marketplace in this tab to scan listings.
          </p>
          <button className={`${secondaryButton} w-full`} onClick={onOpenMarketplace}>
            <Store size={15} /> Open Marketplace
          </button>
        </div>
      ) : pageType === 'grid' ? (
        <button className={`${primaryButton} w-full py-2`} onClick={onSelectGrid} disabled={busy}>
          <MousePointerSquareDashed size={16} /> Select Grid Area
          <kbd className="ml-1 rounded bg-blue-500/60 px-1 text-[10px] font-normal">Alt+S</kbd>
        </button>
      ) : (
        <div className="flex gap-2">
          <button className={`${primaryButton} flex-1 py-2`} onClick={onSelectDetail} disabled={busy}>
            <MousePointerSquareDashed size={16} /> Select Detail Text
          </button>
          <button className={`${secondaryButton} py-2`} onClick={onScanFullDetail} disabled={busy}>
            <FileText size={15} /> Full Description
          </button>
        </div>
      )}

      {pageType === 'grid' && <LayoutToggle value={pageLayout} onChange={onLayoutChange} />}

      {pageType === 'grid' && pageMarkCounts.matched + pageMarkCounts.notMatched > 0 && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Marked on page:{' '}
            <span className="font-medium text-green-700">{pageMarkCounts.matched} matched</span>
            {' · '}
            <span className="font-medium text-slate-700">{pageMarkCounts.notMatched} not matched</span>
          </span>
          <button
            onClick={onClearMarks}
            disabled={busy}
            title="Remove the Matched / Not Matched marks from the page (Discarded and Shortlisted stay)"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
          >
            <Eraser size={12} /> Clear
          </button>
        </div>
      )}

      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span>
          Using <span className="font-medium text-slate-700">{providerLabel}</span>
        </span>
        {!hasApiKey && (
          <button
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 font-medium text-amber-700 hover:underline"
          >
            <KeyRound size={12} /> Add API key
          </button>
        )}
      </div>

      {status.state === 'selecting' && (
        <StatusLine tone="info" icon={<MousePointerSquareDashed size={14} />} onDismiss={onDismiss}>
          Drag a rectangle on the page. Press Esc to cancel.
        </StatusLine>
      )}
      {status.state === 'analyzing' && (
        <StatusLine tone="info" icon={<Loader2 size={14} className="animate-spin" />}>
          {status.label}
        </StatusLine>
      )}
      {status.state === 'error' && (
        <StatusLine tone="error" icon={<AlertCircle size={14} />} onDismiss={onDismiss}>
          {status.message}
        </StatusLine>
      )}
      {status.state === 'info' && (
        <StatusLine tone="neutral" icon={<Info size={14} />} onDismiss={onDismiss}>
          {status.message}
        </StatusLine>
      )}
    </section>
  );
}

const LAYOUTS: { value: PageLayout; label: string; icon: React.ReactNode; hint: string }[] = [
  { value: 'normal', label: 'Normal', icon: <LayoutGrid size={13} />, hint: "Facebook's own layout" },
  { value: 'compact', label: 'Compact', icon: <Rows3 size={13} className="rotate-90" />, hint: 'Smaller cards and thumbnails' },
  { value: 'rows', label: 'Rows', icon: <LayoutList size={13} />, hint: 'One listing per line with a small thumbnail' },
];

/** Switches the Marketplace page between Facebook's layout and denser ones. */
function LayoutToggle({ value, onChange }: { value: PageLayout; onChange: (v: PageLayout) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-slate-500">Page layout</span>
      <div className="grid flex-1 grid-cols-3 gap-0.5 rounded-md bg-slate-100 p-0.5" role="radiogroup" aria-label="Page layout">
        {LAYOUTS.map((l) => (
          <button
            key={l.value}
            role="radio"
            aria-checked={value === l.value}
            title={l.hint}
            onClick={() => onChange(l.value)}
            className={`inline-flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium ${
              value === l.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            {l.icon}
            {l.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function StatusLine({
  tone,
  icon,
  children,
  onDismiss,
}: {
  tone: 'info' | 'error' | 'neutral';
  icon: React.ReactNode;
  children: React.ReactNode;
  onDismiss?: () => void;
}) {
  const tones = {
    info: 'bg-blue-50 text-blue-800 border-blue-200',
    error: 'bg-red-50 text-red-800 border-red-200',
    neutral: 'bg-slate-50 text-slate-700 border-slate-200',
  };
  return (
    <div className={`flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs ${tones[tone]}`}>
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="flex-1 break-words">{children}</span>
      {onDismiss && (
        <button onClick={onDismiss} className="shrink-0 opacity-60 hover:opacity-100" aria-label="Dismiss">
          <X size={13} />
        </button>
      )}
    </div>
  );
}
