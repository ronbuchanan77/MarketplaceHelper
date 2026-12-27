import { ShoppingBag } from 'lucide-react';
import Modal from './Modal';

export default function AboutModal({ onClose }: { onClose: () => void }) {
  const { name, version, version_name } = chrome.runtime.getManifest();
  return (
    <Modal title="About" onClose={onClose}>
      <div className="flex flex-col items-center gap-1 py-6 text-center">
        <ShoppingBag size={32} className="mb-1 text-blue-600" />
        <p className="text-sm font-semibold text-slate-800">{name}</p>
        {/* The build adds version_name: the version, build number and build date. */}
        <p className="text-xs text-slate-500">Version {version_name ?? version}</p>
      </div>
    </Modal>
  );
}
