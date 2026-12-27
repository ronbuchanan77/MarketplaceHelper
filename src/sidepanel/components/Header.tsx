import { Info, Pencil, Plus, Settings, ShoppingBag } from 'lucide-react';
import type { SearchProfile } from '../../types';

interface Props {
  profiles: SearchProfile[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  onEditProfile: () => void;
  onNewProfile: () => void;
  onOpenSettings: () => void;
  onOpenAbout: () => void;
}

const iconBtn =
  'rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

export default function Header({
  profiles,
  activeProfileId,
  onSelectProfile,
  onEditProfile,
  onNewProfile,
  onOpenSettings,
  onOpenAbout,
}: Props) {
  return (
    <header className="border-b border-slate-200 bg-white px-3 py-2.5">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <ShoppingBag size={16} className="text-blue-600" />
          MarketplaceHelper
        </div>
        <div className="flex items-center gap-1">
          <button className={iconBtn} onClick={onOpenAbout} title="About" aria-label="About">
            <Info size={16} />
          </button>
          <button className={iconBtn} onClick={onOpenSettings} title="Settings" aria-label="Settings">
            <Settings size={16} />
          </button>
        </div>
      </div>
      <div className="flex items-center gap-1">
        <label htmlFor="profile-select" className="sr-only">
          Search Profile
        </label>
        <select
          id="profile-select"
          value={activeProfileId}
          onChange={(e) => onSelectProfile(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm font-medium focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button className={iconBtn} onClick={onEditProfile} title="Edit profile" aria-label="Edit profile">
          <Pencil size={15} />
        </button>
        <button className={iconBtn} onClick={onNewProfile} title="New profile" aria-label="New profile">
          <Plus size={16} />
        </button>
      </div>
    </header>
  );
}
