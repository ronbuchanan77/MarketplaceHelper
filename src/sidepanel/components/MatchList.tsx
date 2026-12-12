import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileSearch,
  MessageCircleQuestion,
  SearchX,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import type {
  Confidence,
  DetailAnalysis,
  DetailScan,
  GridScan,
  ListingRecord,
  MatchResult,
  RejectedResult,
  Verdict,
} from '../../types';
import ListingActions from './ListingActions';

export interface ListingInfo {
  listingId: string;
  url: string;
  title: string;
  price: string;
  location?: string;
}

export interface ListingHandlers {
  onOpen: (url: string, newTab: boolean) => void;
  onSave: (info: ListingInfo, aiSummary: string) => void;
  onDiscard: (info: ListingInfo, aiSummary: string) => void;
  onRestore: (listingId: string) => void;
}

interface Props extends ListingHandlers {
  gridScan?: GridScan;
  detailScans: Record<string, DetailScan>;
  records: Record<string, ListingRecord>;
  /** Listing whose detail analysis is open, or null for the match list. */
  viewingDetailId: string | null;
  onViewDetail: (listingId: string | null) => void;
  /** Leaves the analysis view (and takes the page back to the feed if we came from it). */
  onBack: () => void;
  /** Whether rejected listings are marked "Not Matched" on the page (the setting is on). */
  marksOnPage: boolean;
}

const CONFIDENCE_STYLES: Record<Confidence, string> = {
  high: 'bg-green-100 text-green-800',
  medium: 'bg-amber-100 text-amber-800',
  low: 'bg-slate-200 text-slate-700',
};

const VERDICT_META: Record<Verdict, { label: string; cls: string }> = {
  strong_match: { label: 'Strong Match', cls: 'bg-green-600 text-white' },
  potential_match: { label: 'Potential Match', cls: 'bg-amber-500 text-white' },
  pass: { label: 'Pass', cls: 'bg-slate-600 text-white' },
};

export function matchSummary(m: MatchResult): string {
  const specs = m.specs.length ? `\nSpecs: ${m.specs.join(', ')}` : '';
  return `[${m.confidence} confidence] ${m.reason}${specs}`;
}

export function detailSummary(a: DetailAnalysis): string {
  const parts = [`${VERDICT_META[a.verdict].label}: ${a.summary}`];
  if (a.pros.length) parts.push(`Pros: ${a.pros.join('; ')}`);
  if (a.redFlags.length) parts.push(`Red flags: ${a.redFlags.join('; ')}`);
  if (a.sellerQuestions.length) parts.push(`Ask seller: ${a.sellerQuestions.join(' ')}`);
  return parts.join('\n');
}

function timeAgo(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}

export default function MatchList({
  gridScan,
  detailScans,
  records,
  viewingDetailId,
  onViewDetail,
  onBack,
  marksOnPage,
  ...handlers
}: Props) {
  const viewing = viewingDetailId ? detailScans[viewingDetailId] : undefined;
  if (viewing) {
    return (
      <DetailCard
        scan={viewing}
        record={records[viewing.listing.listingId]}
        backLabel={
          gridScan
            ? `Back to ${gridScan.matches.length} match${gridScan.matches.length === 1 ? '' : 'es'}`
            : 'Back'
        }
        onBack={onBack}
        {...handlers}
      />
    );
  }

  const gridIds = new Set(gridScan?.matches.map((m) => m.id));
  const otherAnalyses = Object.values(detailScans)
    .filter((d) => !gridIds.has(d.listing.listingId))
    .sort((a, b) => b.scannedAt - a.scannedAt);

  if (!gridScan && !otherAnalyses.length) {
    return (
      <Empty icon={<Sparkles size={22} />} title="No scans yet">
        Browse Marketplace, click <b>Select Grid Area</b>, and drag over the listings you want the AI to
        screen.
      </Empty>
    );
  }

  return (
    <div className="space-y-2 p-3">
      {gridScan && (
        <>
          <p className="text-[11px] text-slate-500">
            {gridScan.matches.length} match{gridScan.matches.length === 1 ? '' : 'es'} from{' '}
            {gridScan.scannedCount} listing{gridScan.scannedCount === 1 ? '' : 's'}
            {gridScan.skippedDiscarded > 0 && ` · ${gridScan.skippedDiscarded} discarded skipped`} ·{' '}
            {timeAgo(gridScan.scannedAt)} · {gridScan.model}
          </p>
          {gridScan.matches.length === 0 ? (
            <Empty icon={<SearchX size={22} />} title="No matches in that selection">
              None of the selected listings fit this profile.
              {marksOnPage
                ? ' Each one is marked “Not Matched” on the page with the reason.'
                : gridScan.rejected?.length
                  ? ' See why below.'
                  : ' Scroll on and scan the next batch.'}
            </Empty>
          ) : (
            gridScan.matches.map((m) => (
              <MatchCard
                key={m.id}
                match={m}
                status={records[m.id]?.status}
                analysis={detailScans[m.id]?.analysis}
                onViewDetail={() => onViewDetail(m.id)}
                {...handlers}
              />
            ))
          )}
          {/* With page marks off, the reasons have nowhere else to show. */}
          {!marksOnPage && gridScan.rejected && gridScan.rejected.length > 0 && (
            <RejectedSection
              // Remount per scan so the default open state follows the new results.
              key={gridScan.scannedAt}
              items={gridScan.rejected}
              defaultOpen={gridScan.matches.length === 0}
              onOpen={handlers.onOpen}
            />
          )}
        </>
      )}

      {otherAnalyses.length > 0 && (
        <section className="pt-2">
          <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {gridScan ? 'Other analyzed listings' : 'Analyzed listings'}
          </h3>
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
            {otherAnalyses.map((d) => {
              const v = VERDICT_META[d.analysis.verdict];
              return (
                <li key={d.listing.listingId}>
                  <button
                    onClick={() => onViewDetail(d.listing.listingId)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-slate-800">
                        {d.listing.title || `Listing ${d.listing.listingId}`}
                      </span>
                      <span className="block truncate text-[11px] text-slate-500">
                        {[d.listing.price, timeAgo(d.scannedAt)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${v.cls}`}>
                      {v.label}
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-slate-400" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function RejectedSection({
  items,
  defaultOpen,
  onOpen,
}: {
  items: RejectedResult[];
  defaultOpen: boolean;
  onOpen: ListingHandlers['onOpen'];
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="pt-2">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="mb-1.5 flex w-full items-center gap-1 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-700"
      >
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        Not a match ({items.length})
      </button>
      {open && (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
          {items.map(({ id, reason, candidate: c }) => (
            <li key={id} className="px-3 py-2">
              <div className="flex items-baseline gap-2">
                <button
                  onClick={(e) => onOpen(c.url, e.metaKey || e.ctrlKey)}
                  className="min-w-0 flex-1 truncate text-left text-xs font-medium text-slate-800 hover:text-blue-700 hover:underline"
                  title={c.title}
                >
                  {c.title || `Listing ${c.listingId}`}
                </button>
                {c.price && <span className="shrink-0 text-[11px] font-semibold text-slate-600">{c.price}</span>}
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{reason}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MatchCard({
  match,
  status,
  analysis,
  onViewDetail,
  onOpen,
  onSave,
  onDiscard,
  onRestore,
}: {
  match: MatchResult;
  status?: ListingRecord['status'];
  analysis?: DetailAnalysis;
  onViewDetail: () => void;
} & ListingHandlers) {
  const c = match.candidate;
  const info: ListingInfo = c;
  const summary = matchSummary(match);
  return (
    <article
      className={`rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition-opacity ${
        status === 'discarded' ? 'opacity-50' : ''
      }`}
    >
      <div className="mb-1 flex items-start justify-between gap-2">
        <button
          onClick={(e) => onOpen(c.url, e.metaKey || e.ctrlKey)}
          className="text-left text-sm font-medium leading-snug text-slate-900 hover:text-blue-700 hover:underline"
        >
          {c.title || `Listing ${c.listingId}`}
        </button>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${CONFIDENCE_STYLES[match.confidence]}`}
        >
          {match.confidence}
        </span>
      </div>
      <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-xs text-slate-600">
        {c.price && <span className="font-semibold text-slate-900">{c.price}</span>}
        {c.originalPrice && <span className="text-slate-400 line-through">{c.originalPrice}</span>}
        {c.location && <span>· {c.location}</span>}
      </div>
      {match.reason && <p className="mb-2 text-xs leading-relaxed text-slate-700">{match.reason}</p>}
      {match.specs.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {match.specs.map((s) => (
            <span key={s} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
              {s}
            </span>
          ))}
        </div>
      )}
      {analysis && (
        <button
          onClick={onViewDetail}
          className="mb-2 flex w-full items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-left text-xs hover:bg-slate-100"
        >
          <FileSearch size={13} className="shrink-0 text-slate-500" />
          <span className="flex-1 text-slate-700">Detail analysis</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${VERDICT_META[analysis.verdict].cls}`}
          >
            {VERDICT_META[analysis.verdict].label}
          </span>
          <ChevronRight size={13} className="text-slate-400" />
        </button>
      )}
      <ListingActions
        status={status}
        onOpen={(newTab) => onOpen(c.url, newTab)}
        onSave={() => onSave(info, summary)}
        onDiscard={() => onDiscard(info, summary)}
        onRestore={() => onRestore(c.listingId)}
      />
    </article>
  );
}

function DetailCard({
  scan,
  record,
  backLabel,
  onBack,
  onOpen,
  onSave,
  onDiscard,
  onRestore,
}: { scan: DetailScan; record?: ListingRecord; backLabel: string; onBack: () => void } & ListingHandlers) {
  const { listing, analysis } = scan;
  const verdict = VERDICT_META[analysis.verdict];
  const summary = detailSummary(analysis);
  return (
    <div className="p-3">
      <button
        onClick={onBack}
        className="mb-2 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
      >
        <ArrowLeft size={14} /> {backLabel}
      </button>
      <p className="mb-2 text-[11px] text-slate-500">
        Detail analysis · {timeAgo(scan.scannedAt)} · {scan.model}
      </p>
      <article className="space-y-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
        <div>
          <span className={`mb-1.5 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${verdict.cls}`}>
            {verdict.label}
          </span>
          <h3 className="text-sm font-medium leading-snug">{listing.title || `Listing ${listing.listingId}`}</h3>
          {listing.price && <p className="text-xs font-semibold text-slate-700">{listing.price}</p>}
        </div>
        {analysis.summary && <p className="text-xs leading-relaxed text-slate-700">{analysis.summary}</p>}

        <Bullets title="Matches your criteria" items={analysis.pros} icon={<Check size={12} className="text-green-600" />} />
        <Bullets
          title="Red flags / missing info"
          items={analysis.redFlags}
          icon={<AlertTriangle size={12} className="text-amber-600" />}
        />

        {analysis.sellerQuestions.length > 0 && (
          <div>
            <h4 className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <MessageCircleQuestion size={12} /> Ask the seller
            </h4>
            <div className="space-y-1">
              {analysis.sellerQuestions.map((q) => (
                <CopyLine key={q} text={q} />
              ))}
            </div>
          </div>
        )}

        {listing.truncated && (
          <p className="text-[11px] text-amber-700">
            The selected text was long, so only the first 20,000 characters were analyzed.
          </p>
        )}

        <ListingActions
          status={record?.status}
          onOpen={(newTab) => onOpen(listing.url, newTab)}
          onSave={() => onSave(listing, summary)}
          onDiscard={() => onDiscard(listing, summary)}
          onRestore={() => onRestore(listing.listingId)}
        />
      </article>
    </div>
  );
}

function Bullets({ title, items, icon }: { title: string; items: string[]; icon: React.ReactNode }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</h4>
      <ul className="space-y-1">
        {items.map((item) => (
          <li key={item} className="flex gap-1.5 text-xs leading-relaxed text-slate-700">
            <span className="mt-0.5 shrink-0">{icon}</span>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        })
      }
      className="flex w-full items-start gap-2 rounded-md bg-blue-50 px-2 py-1.5 text-left text-xs text-blue-900 hover:bg-blue-100"
      title="Copy to clipboard"
    >
      <span className="flex-1">{text}</span>
      {copied ? <Check size={12} className="mt-0.5 shrink-0" /> : <Copy size={12} className="mt-0.5 shrink-0 opacity-60" />}
    </button>
  );
}

export function Empty({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-2 text-slate-300">{icon}</div>
      <p className="mb-1 text-sm font-medium text-slate-700">{title}</p>
      <p className="text-xs leading-relaxed text-slate-500">{children}</p>
    </div>
  );
}
