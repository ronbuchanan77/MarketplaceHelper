import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { SearchProfile } from '../../types';
import Modal, { inputClass, labelClass, primaryButton, secondaryButton } from './Modal';

interface Props {
  /** Profile to edit, or null to create a new one. */
  profile: SearchProfile | null;
  canDelete: boolean;
  onSave: (profile: SearchProfile, isNew: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
}

export default function ProfileModal({ profile, canDelete, onSave, onDelete, onClose }: Props) {
  const isNew = !profile;
  const [name, setName] = useState(profile?.name ?? '');
  const [prompt, setPrompt] = useState(profile?.prompt ?? '');
  const [mustHaves, setMustHaves] = useState(profile?.mustHaves ?? '');
  const [dealbreakers, setDealbreakers] = useState(profile?.dealbreakers ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const valid = name.trim() && prompt.trim();

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    setError('');
    const now = Date.now();
    try {
      await onSave(
        {
          id: profile?.id ?? '',
          name: name.trim(),
          prompt: prompt.trim(),
          mustHaves: mustHaves.trim() || undefined,
          dealbreakers: dealbreakers.trim() || undefined,
          createdAt: profile?.createdAt ?? now,
          updatedAt: now,
        },
        isNew,
      );
      onClose();
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!profile) return;
    if (
      !window.confirm(
        `Delete "${profile.name}"? Its shortlist and discarded listings will be deleted too. This can't be undone.`,
      )
    )
      return;
    try {
      await onDelete(profile.id);
      onClose();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <Modal
      title={isNew ? 'New Search Profile' : 'Edit Search Profile'}
      onClose={onClose}
      footer={
        <>
          {!isNew && canDelete && (
            <button
              onClick={remove}
              className="mr-auto inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-red-600 hover:bg-red-50"
            >
              <Trash2 size={14} /> Delete
            </button>
          )}
          <button className={`${secondaryButton} ${isNew || !canDelete ? 'ml-auto' : ''}`} onClick={onClose}>
            Cancel
          </button>
          <button className={primaryButton} onClick={save} disabled={!valid || saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="pf-name">
            Profile name
          </label>
          <input
            id="pf-name"
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder='e.g. "24hr XC MTB"'
            autoFocus
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="pf-prompt">
            What are you looking for?
          </label>
          <textarea
            id="pf-prompt"
            className={inputClass}
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="I'm looking for an all carbon XC MTB suitable for a 24hr adventure race"
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="pf-must">
            Must-haves / constraints <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <textarea
            id="pf-must"
            className={inputClass}
            rows={2}
            value={mustHaves}
            onChange={(e) => setMustHaves(e.target.value)}
            placeholder="Carbon frame, 29er, size L/XL, under C$3,500"
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="pf-deal">
            Dealbreakers <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <textarea
            id="pf-deal"
            className={inputClass}
            rows={2}
            value={dealbreakers}
            onChange={(e) => setDealbreakers(e.target.value)}
            placeholder="Enduro/downhill bikes, gravel bikes, alloy frames"
          />
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
    </Modal>
  );
}
