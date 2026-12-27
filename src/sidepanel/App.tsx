import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { activeModel, runDetailAnalysis, runGridScan, toUserMessage } from '../lib/ai';
import {
  isFromContentMessage,
  pageTypeFromUrl,
  sendToTab,
  type FromContentMessage,
  type FullDetailResponse,
  type OpenListingResponse,
  type StartSelectionResponse,
} from '../lib/messaging';
import {
  addPageMarks,
  clearPageMarks,
  deleteProfile,
  loadAll,
  normalizePageMark,
  newProfileId,
  onStorageChange,
  putListing,
  removeListing,
  setDetailScan,
  setLastScan,
  updateListing,
  updateSettings,
  upsertProfile,
} from '../lib/storage';
import type {
  DetailExtraction,
  GridScan,
  ListingRecord,
  ListingStatus,
  MatchResult,
  RejectedResult,
  ScanCandidate,
  ScanMode,
  StorageSchema,
} from '../types';
import DiscardedTab from './components/DiscardedTab';
import Header from './components/Header';
import AboutModal from './components/AboutModal';
import MatchList, { type ListingInfo } from './components/MatchList';
import ProfileModal from './components/ProfileModal';
import ScanControls, { type ScanStatus } from './components/ScanControls';
import SettingsModal from './components/SettingsModal';
import ShortlistTab from './components/ShortlistTab';

type Tab = 'matches' | 'shortlist' | 'discarded';
type ModalState = { kind: 'about' } | { kind: 'settings' } | { kind: 'profile'; isNew: boolean } | null;

const MARKETPLACE_URL = 'https://www.facebook.com/marketplace/';

export default function App() {
  const [data, setData] = useState<StorageSchema | null>(null);
  const [activeTab, setActiveTab] = useState<{ id?: number; url?: string }>({});
  const [status, setStatus] = useState<ScanStatus>({ state: 'idle' });
  const [tab, setTab] = useState<Tab>('matches');
  const [modal, setModal] = useState<ModalState>(null);
  /** Listing whose detail analysis is shown in the Matches tab (null = match list). */
  const [viewingDetailId, setViewingDetailId] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const listScrollTop = useRef(0);
  /** Tab that went from the Marketplace feed to a listing, so "Back" can return it there. */
  const cameFromFeedTab = useRef<number | null>(null);
  const prevPage = useRef<{ tabId?: number; type: string }>({ type: 'other' });

  // Message handlers run outside React's render cycle; keep the latest state in refs.
  const dataRef = useRef(data);
  dataRef.current = data;
  const tabRef = useRef(activeTab);
  tabRef.current = activeTab;

  // ---------- Storage ----------
  useEffect(() => {
    const refresh = () => loadAll().then(setData).catch(console.error);
    refresh();
    return onStorageChange(['settings', 'profiles', 'listings', 'lastScans', 'detailScans', 'pageMarks'], refresh);
  }, []);

  // ---------- The panel's own browser tab ----------
  // The panel is opened for one tab only (see the service worker) and is hidden in
  // every other tab, so it stays bound to the tab that was active when it opened.
  useEffect(() => {
    let tabId: number | undefined;
    const refresh = async () => {
      const t =
        tabId === undefined
          ? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
          : await chrome.tabs.get(tabId).catch(() => undefined);
      tabId = t?.id;
      setActiveTab({ id: t?.id, url: t?.url });
    };
    refresh();
    const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (id === tabRef.current.id && (info.url || info.status === 'complete')) refresh();
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => chrome.tabs.onUpdated.removeListener(onUpdated);
  }, []);

  const pageType = pageTypeFromUrl(activeTab.url);

  // Make sure the page script is alive in the Facebook tab (it may be stale after
  // an extension reload); sendToTab injects it if it doesn't answer.
  useEffect(() => {
    if (activeTab.id === undefined || pageType === 'other') return;
    sendToTab(activeTab.id, { type: 'PING' }).catch(() => undefined);
  }, [activeTab.id, pageType]);
  const pageListingId = activeTab.url?.match(/\/marketplace\/item\/(\d+)/)?.[1] ?? null;
  const settings = data?.settings;
  const profile = data?.profiles.find((p) => p.id === settings?.activeProfileId) ?? data?.profiles[0];
  const records = useMemo(
    () => (profile && data ? data.listings[profile.id] ?? {} : {}),
    [data, profile],
  );
  const detailScans = useMemo(
    () => (profile && data ? data.detailScans[profile.id] ?? {} : {}),
    [data, profile],
  );
  const pageMarkCounts = useMemo(() => {
    // Count only what the page shows as Matched / Not Matched: your own Discard or
    // Shortlist replaces the AI's mark on the card.
    const marks = Object.entries((profile && data?.pageMarks[profile.id]) ?? {})
      .filter(([id]) => {
        const status = records[id]?.status;
        return status !== 'discarded' && status !== 'shortlisted';
      })
      .map(([, m]) => normalizePageMark(m));
    const matched = marks.filter((m) => m.verdict === 'match').length;
    return { matched, notMatched: marks.length - matched };
  }, [data, profile, records]);
  const shortlisted = useMemo(() => byStatus(records, 'shortlisted'), [records]);
  const discarded = useMemo(() => byStatus(records, 'discarded'), [records]);

  // ---------- Matches navigation ----------
  const showDetail = useCallback((id: string | null) => {
    setViewingDetailId((current) => {
      // Remember where the user was in the match list so "Back" returns there.
      if (id && !current && mainRef.current) listScrollTop.current = mainRef.current.scrollTop;
      return id;
    });
  }, []);

  useLayoutEffect(() => {
    if (!mainRef.current) return;
    mainRef.current.scrollTop = viewingDetailId ? 0 : listScrollTop.current;
  }, [viewingDetailId]);

  // The panel follows the browser tab: on an analyzed listing show its analysis,
  // back on the feed show the match list again.
  const hasAnalysisForPage = !!(pageListingId && detailScans[pageListingId]);
  useEffect(() => {
    if (pageType === 'grid') showDetail(null);
    else if (pageType === 'detail' && pageListingId && hasAnalysisForPage) showDetail(pageListingId);
  }, [pageType, pageListingId, hasAnalysisForPage, showDetail]);

  // Remember when a tab moves from the feed to a listing (our Open button or the
  // user clicking a card on the page), so the panel's Back can undo it.
  useEffect(() => {
    const prev = prevPage.current;
    if (activeTab.id !== undefined && prev.tabId === activeTab.id) {
      if (prev.type === 'grid' && pageType === 'detail') cameFromFeedTab.current = activeTab.id;
      if (pageType !== 'detail' && cameFromFeedTab.current === activeTab.id) cameFromFeedTab.current = null;
    }
    prevPage.current = { tabId: activeTab.id, type: pageType };
  }, [activeTab.id, pageType]);

  // ---------- AI calls ----------
  const analyzeGrid = useCallback(async (candidates: ScanCandidate[]) => {
    const d = dataRef.current;
    const prof = d?.profiles.find((p) => p.id === d.settings.activeProfileId);
    if (!d || !prof) return;
    if (!candidates.length) {
      setStatus({ state: 'error', message: 'No Marketplace listings found in the selected area. Try a larger rectangle.' });
      return;
    }
    // Pre-filter: listings discarded in this profile never reach the AI.
    const profRecords = d.listings[prof.id] ?? {};
    const fresh = candidates.filter((c) => profRecords[c.listingId]?.status !== 'discarded');
    const skipped = candidates.length - fresh.length;
    if (!fresh.length) {
      setStatus({ state: 'info', message: `All ${candidates.length} selected listings are already discarded.` });
      return;
    }

    const s = d.settings;
    const providerName = s.activeProvider === 'gemini' ? 'Gemini' : 'Claude';
    setStatus({ state: 'analyzing', label: `Asking ${providerName} about ${fresh.length} listing${fresh.length === 1 ? '' : 's'}…` });
    try {
      const { matches, rejected } = await runGridScan(s, prof, fresh);
      const byId = new Map(fresh.map((c) => [c.listingId, c]));
      const results: MatchResult[] = matches.map((m) => ({ ...m, candidate: byId.get(m.id)! }));
      const rejectedResults: RejectedResult[] = rejected.map((r) => ({ ...r, candidate: byId.get(r.id)! }));
      const scan: GridScan = {
        kind: 'grid',
        scannedAt: Date.now(),
        provider: s.activeProvider,
        model: activeModel(s),
        scannedCount: fresh.length,
        skippedDiscarded: skipped,
        matches: results,
        rejected: rejectedResults,
      };
      await setLastScan(prof.id, scan);
      await addPageMarks(prof.id, scan);
      listScrollTop.current = 0;
      setViewingDetailId(null);
      setTab('matches');
      setStatus({ state: 'idle' });
    } catch (err) {
      setStatus({ state: 'error', message: toUserMessage(err) });
    }
  }, []);

  const analyzeDetail = useCallback(async (detail: DetailExtraction) => {
    const d = dataRef.current;
    const prof = d?.profiles.find((p) => p.id === d.settings.activeProfileId);
    if (!d || !prof) return;
    if (!detail.text.trim()) {
      setStatus({ state: 'error', message: 'No text found in the selected area. Try selecting the description again.' });
      return;
    }
    const s = d.settings;
    setStatus({ state: 'analyzing', label: `Analyzing listing with ${s.activeProvider === 'gemini' ? 'Gemini' : 'Claude'}…` });
    try {
      const analysis = await runDetailAnalysis(s, prof, detail);
      await setDetailScan(prof.id, {
        kind: 'detail',
        scannedAt: Date.now(),
        provider: s.activeProvider,
        model: activeModel(s),
        listing: detail,
        analysis,
      });
      showDetail(detail.listingId);
      setTab('matches');
      setStatus({ state: 'idle' });
    } catch (err) {
      setStatus({ state: 'error', message: toUserMessage(err) });
    }
  }, [showDetail]);

  // ---------- Content script results ----------
  useEffect(() => {
    const listener = (msg: unknown, sender: chrome.runtime.MessageSender) => {
      if (!isFromContentMessage(msg)) return;
      // Ignore pages in other windows.
      if (sender.tab?.id !== undefined && tabRef.current.id !== undefined && sender.tab.id !== tabRef.current.id) {
        return;
      }
      handleContentMessage(msg);
    };
    const handleContentMessage = (msg: FromContentMessage) => {
      switch (msg.type) {
        case 'SELECTION_STATE':
          setStatus(msg.state === 'started' ? { state: 'selecting' } : { state: 'idle' });
          break;
        case 'GRID_RESULT':
          analyzeGrid(msg.candidates);
          break;
        case 'DETAIL_RESULT':
          analyzeDetail(msg.detail);
          break;
        case 'EXTRACTION_ERROR':
          setStatus({ state: 'error', message: `Could not read the page: ${msg.error}` });
          break;
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [analyzeGrid, analyzeDetail]);

  // ---------- Scan triggers ----------
  const startSelection = async (mode: ScanMode) => {
    if (activeTab.id === undefined) return;
    setStatus({ state: 'selecting' });
    try {
      const res = await sendToTab<StartSelectionResponse>(activeTab.id, { type: 'START_SELECTION', mode });
      if (!res?.ok) throw new Error(res?.error ?? 'unknown error');
    } catch (err) {
      setStatus({
        state: 'error',
        message: `Couldn't reach the Marketplace page. Reload the tab and try again. (${toUserMessage(err)})`,
      });
    }
  };

  const scanFullDetail = async () => {
    if (activeTab.id === undefined) return;
    try {
      const res = await sendToTab<FullDetailResponse>(activeTab.id, { type: 'SCAN_FULL_DETAIL' });
      if (!res?.ok || !res.detail) throw new Error(res?.error ?? 'no listing text found');
      await analyzeDetail(res.detail);
    } catch (err) {
      setStatus({
        state: 'error',
        message: `Couldn't read the listing. Reload the tab and try again. (${toUserMessage(err)})`,
      });
    }
  };

  // ---------- Listing actions ----------
  const setListingStatus = (info: ListingInfo, statusValue: ListingStatus, aiSummary: string) => {
    if (!profile) return;
    putListing(profile.id, {
      listingId: info.listingId,
      url: info.url,
      title: info.title,
      price: info.price,
      location: info.location,
      status: statusValue,
      // Keep an earlier, richer summary (e.g. from a detail analysis) if this one is empty.
      aiSummary: aiSummary || records[info.listingId]?.aiSummary,
      updatedAt: Date.now(),
    });
  };

  /**
   * Opens a listing in the current tab. From the feed it clicks the card on the page,
   * so Facebook navigates in-app and Back returns to the same scroll position.
   * Ctrl/Cmd-click opens it in a new tab instead.
   */
  const openListing = async (url: string, newTab: boolean) => {
    const tabId = activeTab.id;
    if (newTab || tabId === undefined) {
      chrome.tabs.create({ url });
      return;
    }
    const listingId = url.match(/\/marketplace\/item\/(\d+)/)?.[1];
    if (pageType === 'grid') {
      cameFromFeedTab.current = tabId;
      if (listingId) {
        const res = await sendToTab<OpenListingResponse>(tabId, { type: 'OPEN_LISTING', listingId }).catch(
          () => null,
        );
        if (res?.ok) return;
      }
    }
    chrome.tabs.update(tabId, { url });
  };

  /** Panel "Back": show the match list and, if this tab came from the feed, go back to it. */
  const backToList = () => {
    showDetail(null);
    const tabId = activeTab.id;
    if (tabId !== undefined && pageType === 'detail' && cameFromFeedTab.current === tabId) {
      cameFromFeedTab.current = null;
      chrome.tabs.goBack(tabId).catch(() => undefined);
    }
  };

  const goToMarketplace = () => {
    if (activeTab.id === undefined) chrome.tabs.create({ url: MARKETPLACE_URL });
    else chrome.tabs.update(activeTab.id, { url: MARKETPLACE_URL });
  };

  const listingHandlers = {
    onOpen: openListing,
    onSave: (info: ListingInfo, summary: string) => setListingStatus(info, 'shortlisted', summary),
    onDiscard: (info: ListingInfo, summary: string) => setListingStatus(info, 'discarded', summary),
    onRestore: (id: string) => profile && removeListing(profile.id, id),
  };

  if (!data || !settings || !profile) {
    return <div className="p-4 text-sm text-slate-500">Loading…</div>;
  }

  const hasApiKey = !!(settings.activeProvider === 'gemini' ? settings.geminiApiKey : settings.claudeApiKey);
  const providerLabel = `${settings.activeProvider === 'gemini' ? 'Gemini' : 'Claude'} · ${activeModel(settings)}`;

  return (
    <div className="flex h-full flex-col">
      <Header
        profiles={data.profiles}
        activeProfileId={profile.id}
        onSelectProfile={(id) => {
          updateSettings({ activeProfileId: id });
          setStatus({ state: 'idle' });
          listScrollTop.current = 0;
          setViewingDetailId(null);
        }}
        onEditProfile={() => setModal({ kind: 'profile', isNew: false })}
        onNewProfile={() => setModal({ kind: 'profile', isNew: true })}
        onOpenSettings={() => setModal({ kind: 'settings' })}
        onOpenAbout={() => setModal({ kind: 'about' })}
      />

      <ScanControls
        pageType={pageType}
        status={status}
        providerLabel={providerLabel}
        hasApiKey={hasApiKey}
        pageLayout={settings.pageLayout}
        onLayoutChange={(pageLayout) => updateSettings({ pageLayout })}
        onSelectGrid={() => startSelection('grid')}
        onSelectDetail={() => startSelection('detail')}
        onScanFullDetail={scanFullDetail}
        onOpenMarketplace={goToMarketplace}
        onOpenSettings={() => setModal({ kind: 'settings' })}
        onDismiss={() => setStatus({ state: 'idle' })}
        pageMarkCounts={pageMarkCounts}
        onClearMarks={() => clearPageMarks(profile.id)}
      />

      <nav className="flex border-b border-slate-200 bg-white text-sm" role="tablist">
        <TabButton
          active={tab === 'matches'}
          onClick={() => {
            // Clicking Matches while viewing an analysis returns to the list.
            if (tab === 'matches') showDetail(null);
            setTab('matches');
          }}
        >
          Matches
        </TabButton>
        <TabButton active={tab === 'shortlist'} onClick={() => setTab('shortlist')}>
          Shortlist ({shortlisted.length})
        </TabButton>
        <TabButton active={tab === 'discarded'} onClick={() => setTab('discarded')}>
          Discarded ({discarded.length})
        </TabButton>
      </nav>

      <main ref={mainRef} className="flex-1 overflow-y-auto">
        {tab === 'matches' && (
          <MatchList
            gridScan={data.lastScans[profile.id]}
            detailScans={detailScans}
            records={records}
            viewingDetailId={viewingDetailId}
            onViewDetail={showDetail}
            onBack={backToList}
            marksOnPage={data.settings.dimDiscardedOnPage}
            {...listingHandlers}
          />
        )}
        {tab === 'shortlist' && (
          <ShortlistTab
            records={shortlisted}
            onOpen={openListing}
            onNotesChange={(id, notes) => updateListing(profile.id, id, { userNotes: notes })}
            onDiscard={(id) => updateListing(profile.id, id, { status: 'discarded' })}
            onRemove={(id) => removeListing(profile.id, id)}
          />
        )}
        {tab === 'discarded' && (
          <DiscardedTab
            records={discarded}
            onOpen={openListing}
            onRestore={(id) => removeListing(profile.id, id)}
          />
        )}
      </main>

      {modal?.kind === 'about' && <AboutModal onClose={() => setModal(null)} />}
      {modal?.kind === 'settings' && (
        <SettingsModal
          settings={settings}
          onSave={async (partial) => {
            await updateSettings(partial);
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === 'profile' && (
        <ProfileModal
          profile={modal.isNew ? null : profile}
          canDelete={data.profiles.length > 1}
          onSave={async (p, isNew) => {
            const saved = isNew ? { ...p, id: newProfileId() } : p;
            await upsertProfile(saved);
            if (isNew) await updateSettings({ activeProfileId: saved.id });
          }}
          onDelete={deleteProfile}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

function byStatus(records: Record<string, ListingRecord>, status: ListingStatus): ListingRecord[] {
  return Object.values(records)
    .filter((r) => r.status === status)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`flex-1 border-b-2 px-2 py-2 text-xs font-medium transition-colors ${
        active ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'
      }`}
    >
      {children}
    </button>
  );
}
