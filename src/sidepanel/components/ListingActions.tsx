import { Bookmark, BookmarkCheck, ExternalLink, EyeOff, RotateCcw } from 'lucide-react';
import type { ListingStatus } from '../../types';

interface Props {
  status?: ListingStatus;
  onOpen: (newTab: boolean) => void;
  onSave: () => void;
  onDiscard: () => void;
  onRestore: () => void;
}

const btn =
  'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors disabled:cursor-default';

/** Open / Shortlist / Discard row shared by match and detail cards. */
export default function ListingActions({ status, onOpen, onSave, onDiscard, onRestore }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        className={`${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
        onClick={(e) => onOpen(e.metaKey || e.ctrlKey)}
        title="Open the listing (Ctrl/Cmd-click: open in a new tab)"
      >
        <ExternalLink size={13} /> Open
      </button>
      {status === 'discarded' ? (
        <button
          className={`${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
          onClick={onRestore}
        >
          <RotateCcw size={13} /> Restore
        </button>
      ) : (
        <>
          <button
            className={`${btn} ${
              status === 'shortlisted'
                ? 'bg-green-100 text-green-800'
                : 'bg-green-600 text-white hover:bg-green-700'
            }`}
            onClick={onSave}
            disabled={status === 'shortlisted'}
          >
            {status === 'shortlisted' ? <BookmarkCheck size={13} /> : <Bookmark size={13} />}
            {status === 'shortlisted' ? 'Shortlisted' : 'Shortlist'}
          </button>
          <button
            className={`${btn} border border-slate-300 bg-white text-slate-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700`}
            onClick={onDiscard}
          >
            <EyeOff size={13} /> Discard
          </button>
        </>
      )}
    </div>
  );
}
