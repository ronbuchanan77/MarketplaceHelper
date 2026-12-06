import { EyeOff, RotateCcw } from 'lucide-react';
import type { ListingRecord } from '../../types';
import { Empty } from './MatchList';

interface Props {
  records: ListingRecord[];
  onOpen: (url: string, newTab: boolean) => void;
  onRestore: (listingId: string) => void;
}

export default function DiscardedTab({ records, onOpen, onRestore }: Props) {
  if (!records.length) {
    return (
      <Empty icon={<EyeOff size={22} />} title="Nothing discarded">
        Discarded listings are skipped in future scans and dimmed on the Marketplace page.
      </Empty>
    );
  }
  return (
    <ul className="divide-y divide-slate-200 bg-white">
      {records.map((r) => (
        <li key={r.listingId} className="flex items-center gap-2 px-3 py-2">
          <button
            onClick={(e) => onOpen(r.url, e.metaKey || e.ctrlKey)}
            className="min-w-0 flex-1 text-left"
            title={r.title}
          >
            <span className="block truncate text-xs font-medium text-slate-700 hover:text-blue-700 hover:underline">
              {r.title || `Listing ${r.listingId}`}
            </span>
            <span className="block truncate text-[11px] text-slate-500">
              {[r.price, r.location].filter(Boolean).join(' · ')}
            </span>
          </button>
          <button
            onClick={() => onRestore(r.listingId)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw size={12} /> Restore
          </button>
        </li>
      ))}
    </ul>
  );
}
