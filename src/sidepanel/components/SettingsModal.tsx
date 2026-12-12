import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { CLAUDE_MODEL_OPTIONS, GEMINI_MODEL_OPTIONS } from '../../lib/storage';
import type { AIProvider, AppSettings } from '../../types';
import Modal, { inputClass, labelClass, primaryButton, secondaryButton } from './Modal';

interface Props {
  settings: AppSettings;
  onSave: (partial: Partial<AppSettings>) => Promise<void>;
  onClose: () => void;
}

export default function SettingsModal({ settings, onSave, onClose }: Props) {
  const [form, setForm] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    setSaving(true);
    await onSave({
      activeProvider: form.activeProvider,
      geminiApiKey: form.geminiApiKey?.trim() || undefined,
      geminiModel: form.geminiModel.trim() || GEMINI_MODEL_OPTIONS[0],
      claudeApiKey: form.claudeApiKey?.trim() || undefined,
      claudeModel: form.claudeModel.trim() || CLAUDE_MODEL_OPTIONS[0],
      dimDiscardedOnPage: form.dimDiscardedOnPage,
    });
    onClose();
  };

  return (
    <Modal
      title="Settings"
      onClose={onClose}
      footer={
        <>
          <button className={`${secondaryButton} ml-auto`} onClick={onClose}>
            Cancel
          </button>
          <button className={primaryButton} onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <span className={labelClass}>AI provider</span>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
            {(['gemini', 'claude'] as AIProvider[]).map((p) => (
              <button
                key={p}
                onClick={() => set('activeProvider', p)}
                className={`rounded-md py-1.5 text-sm font-medium ${
                  form.activeProvider === p ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {p === 'gemini' ? 'Google Gemini' : 'Anthropic Claude'}
              </button>
            ))}
          </div>
        </div>

        <ProviderFields
          title="Google Gemini"
          keyValue={form.geminiApiKey ?? ''}
          onKey={(v) => set('geminiApiKey', v)}
          model={form.geminiModel}
          onModel={(v) => set('geminiModel', v)}
          options={GEMINI_MODEL_OPTIONS}
          listId="gemini-models"
          keyHint="Get a key at aistudio.google.com"
          active={form.activeProvider === 'gemini'}
        />
        <ProviderFields
          title="Anthropic Claude"
          keyValue={form.claudeApiKey ?? ''}
          onKey={(v) => set('claudeApiKey', v)}
          model={form.claudeModel}
          onModel={(v) => set('claudeModel', v)}
          options={CLAUDE_MODEL_OPTIONS}
          listId="claude-models"
          keyHint="Get a key at platform.claude.com"
          active={form.activeProvider === 'claude'}
        />

        <label className="flex cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            checked={form.dimDiscardedOnPage}
            onChange={(e) => set('dimDiscardedOnPage', e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-blue-600"
          />
          <span className="text-sm">
            Mark listings on the page
            <span className="block text-xs text-slate-500">
              In the Marketplace feed, gives AI matches a green border and a “Matched” label, and fades
              discarded and non-matching cards with a “Discarded” / “Not Matched” label.
            </span>
          </span>
        </label>

        <p className="rounded-md bg-slate-50 px-2.5 py-2 text-[11px] leading-relaxed text-slate-500">
          API keys are stored only in this browser (<code>chrome.storage.local</code>) and are sent only to
          the provider’s official API. Scans send listing text only: no images, URLs or page HTML.
        </p>
      </div>
    </Modal>
  );
}

function ProviderFields({
  title,
  keyValue,
  onKey,
  model,
  onModel,
  options,
  listId,
  keyHint,
  active,
}: {
  title: string;
  keyValue: string;
  onKey: (v: string) => void;
  model: string;
  onModel: (v: string) => void;
  options: string[];
  listId: string;
  keyHint: string;
  active: boolean;
}) {
  const [show, setShow] = useState(false);
  const id = listId.replace('-models', '');
  return (
    <fieldset className={`space-y-2 rounded-lg border p-3 ${active ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200'}`}>
      <legend className="px-1 text-xs font-semibold text-slate-700">{title}</legend>
      <div>
        <label className={labelClass} htmlFor={`${id}-key`}>
          API key
        </label>
        <div className="flex gap-1">
          <input
            id={`${id}-key`}
            type={show ? 'text' : 'password'}
            className={inputClass}
            value={keyValue}
            onChange={(e) => onKey(e.target.value)}
            placeholder="Paste your API key"
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="rounded-md border border-slate-300 px-2 text-slate-500 hover:bg-slate-50"
            aria-label={show ? 'Hide key' : 'Show key'}
          >
            {show ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>
        <p className="mt-1 text-[11px] text-slate-400">{keyHint}</p>
      </div>
      <div>
        <label className={labelClass} htmlFor={`${id}-model`}>
          Model
        </label>
        <input
          id={`${id}-model`}
          list={listId}
          className={inputClass}
          value={model}
          onChange={(e) => onModel(e.target.value)}
          spellCheck={false}
        />
        <datalist id={listId}>
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
        <p className="mt-1 text-[11px] text-slate-400">
          {options[0]} is fast and cheap; {options[1]} reasons more deeply. Any model id works.
        </p>
      </div>
    </fieldset>
  );
}
