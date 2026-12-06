import { Bookmark, ExternalLink, EyeOff, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ListingRecord } from '../../types';
import { Empty } from './MatchList';

interface Props {
  records: ListingRecord[];
  onOpen: (url: string, newTab: boolean) => void;
  onNotesChange: (listingId: string, notes: string) => void;
  onDiscard: (listingId: string) => void;
  onRemove: (listingId: string) => void;
}

export default function ShortlistTab({ records, onOpen, onNotesChange, onDiscard, onRemove }: Props) {
  if (!records.length) {
    return (
      <Empty icon={<Bookmark size={22} />} title="Shortlist is empty">
        Shortlist promising listings from your scan results and they'll show up here with the AI notes.
      </Empty>
    );
  }
  return (
    <div className="space-y-2 p-3">
      {records.map((r) => (
        <ShortlistCard
          key={r.listingId}
          record={r}
          onOpen={onOpen}
          onNotesChange={onNotesChange}
          onDiscard={onDiscard}
          onRemove={onRemove}
        />
      ))}
    </div>
  );
}

function ShortlistCard({
  record: r,
  onOpen,
  onNotesChange,
  onDiscard,
  onRemove,
}: Omit<Props, 'records'> & { record: ListingRecord }) {
  const [notes, setNotes] = useState(r.userNotes ?? '');
  useEffect(() => setNotes(r.userNotes ?? ''), [r.userNotes]);

  return (
    <article className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <button
        onClick={(e) => onOpen(r.url, e.metaKey || e.ctrlKey)}
        className="mb-0.5 flex items-start gap-1 text-left text-sm font-medium leading-snug hover:text-blue-700 hover:underline"
      >
        {r.title || `Listing ${r.listingId}`}
        <ExternalLink size={12} className="mt-1 shrink-0 opacity-50" />
      </button>
      <div className="mb-2 text-xs text-slate-600">
        {r.price && <span className="font-semibold text-slate-900">{r.price}</span>}
        {r.location && <span> · {r.location}</span>}
      </div>
      {r.aiSummary && (
        <p className="mb-2 whitespace-pre-line rounded-md bg-slate-50 px-2 py-1.5 text-xs leading-relaxed text-slate-700">
          {r.aiSummary}
        </p>
      )}
      <label className="sr-only" htmlFor={`notes-${r.listingId}`}>
        Your notes
      </label>
      <textarea
        id={`notes-${r.listingId}`}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => notes !== (r.userNotes ?? '') && onNotesChange(r.listingId, notes)}
        placeholder="Your notes (seller replies, viewing time…)"
        rows={2}
        className="mb-2 w-full resize-y rounded-md border border-slate-200 px-2 py-1.5 text-xs placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
      />
      <div className="flex gap-1.5">
        <button
          onClick={() => onDiscard(r.listingId)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
        >
          <EyeOff size={13} /> Discard
        </button>
        <button
          onClick={() => onRemove(r.listingId)}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          <Trash2 size={13} /> Remove
        </button>
      </div>
    </article>
  );
}
