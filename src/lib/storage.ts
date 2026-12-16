import type {
  AppSettings,
  DetailScan,
  GridScan,
  ListingRecord,
  PageMark,
  ProfileListingsMap,
  SearchProfile,
  StorageSchema,
} from '../types';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-5-5';

// Index 0 is the fast default; index 1 is the deeper-reasoning option.
export const GEMINI_MODEL_OPTIONS = ['gemini-3.8-flash', 'gemini-3.1-pro-preview'];
export const CLAUDE_MODEL_OPTIONS = ['claude-haiku-5-5', 'claude-sonnet-5-5'];

/** Model ids that were defaults or options in earlier builds and are now retired. */
const RETIRED_MODEL_MAP: Record<string, string> = {
  'gemini-2.5-flash': DEFAULT_GEMINI_MODEL,
  'gemini-2.5-pro': GEMINI_MODEL_OPTIONS[1],
  'claude-haiku-4-5': DEFAULT_CLAUDE_MODEL,
  'claude-sonnet-4-6': CLAUDE_MODEL_OPTIONS[1],
};

const now = Date.now();

export const DEFAULT_PROFILES: SearchProfile[] = [
  {
    id: 'default-xc-mtb',
    name: '24hr XC Carbon MTB',
    prompt: "I'm looking for an all carbon XC MTB suitable for a 24hr adventure race.",
    mustHaves: 'Carbon frame, 29er, hardtail or short-travel XC, size L/XL, under C$3,500',
    dealbreakers: 'Enduro/downhill bikes, gravel bikes, alloy frames',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'default-bunkhouse-camper',
    name: 'Bunkhouse Camper',
    prompt: 'Travel trailer with a bunkhouse for a family of five, towable by a half-ton truck.',
    mustHaves: 'Bunkhouse layout, dry weight under 6,000 lb, 2015 or newer, under C$30,000',
    dealbreakers: 'Fifth wheels, water damage, salvage/rebuilt titles',
    createdAt: now,
    updatedAt: now,
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  activeProvider: 'gemini',
  geminiModel: DEFAULT_GEMINI_MODEL,
  claudeModel: DEFAULT_CLAUDE_MODEL,
  activeProfileId: DEFAULT_PROFILES[0].id,
  dimDiscardedOnPage: true,
  pageLayout: 'normal',
};

// ---------- Low-level typed access ----------

export async function getKey<K extends keyof StorageSchema>(
  key: K,
): Promise<StorageSchema[K] | undefined> {
  const result = await chrome.storage.local.get(key);
  return result[key] as StorageSchema[K] | undefined;
}

export async function setKey<K extends keyof StorageSchema>(
  key: K,
  value: StorageSchema[K],
): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

// ---------- Write lock ----------

/**
 * Every helper below that reads a key, changes it and writes it back runs under
 * this lock, so two writers (two quick clicks, the side panel and the service
 * worker) never read the same old value and overwrite each other's change.
 * Extension pages and the service worker share one origin, so navigator.locks
 * serializes across them. Page (content) scripts must not write: they ask the
 * service worker instead (see PAGE_LISTING_ACTION).
 */
let localChain: Promise<unknown> = Promise.resolve();

export function withStorageLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request('mph-storage', fn) as Promise<T>;
  }
  const run = localChain.then(fn, fn);
  localChain = run.catch(() => undefined);
  return run;
}

/** Seeds defaults on first run and returns a complete snapshot. */
export async function loadAll(): Promise<StorageSchema> {
  return withStorageLock(loadAllLocked);
}

async function loadAllLocked(): Promise<StorageSchema> {
  const raw = (await chrome.storage.local.get([
    'settings',
    'profiles',
    'listings',
    'lastScans',
    'detailScans',
    'pageMarks',
  ])) as Partial<StorageSchema>;

  const patch: Partial<StorageSchema> = {};
  const profiles = raw.profiles?.length ? raw.profiles : DEFAULT_PROFILES;
  if (!raw.profiles?.length) patch.profiles = profiles;

  const settings: AppSettings = { ...DEFAULT_SETTINGS, ...raw.settings };
  if (!profiles.some((p) => p.id === settings.activeProfileId)) {
    settings.activeProfileId = profiles[0].id;
  }
  // Swap retired model ids saved by earlier builds for their current equivalents.
  const geminiRetired = RETIRED_MODEL_MAP[settings.geminiModel] !== undefined;
  const claudeRetired = RETIRED_MODEL_MAP[settings.claudeModel] !== undefined;
  if (geminiRetired) settings.geminiModel = RETIRED_MODEL_MAP[settings.geminiModel];
  if (claudeRetired) settings.claudeModel = RETIRED_MODEL_MAP[settings.claudeModel];
  if (
    !raw.settings ||
    raw.settings.activeProfileId !== settings.activeProfileId ||
    geminiRetired ||
    claudeRetired
  ) {
    patch.settings = settings;
  }

  const listings = raw.listings ?? {};
  // Older versions stored a detail analysis in lastScans, replacing the grid scan.
  // Move any of those into detailScans so lastScans only ever holds grid scans.
  const lastScans: Record<string, GridScan> = {};
  const detailScans = { ...raw.detailScans };
  let migrated = false;
  for (const [pid, scan] of Object.entries(
    (raw.lastScans ?? {}) as Record<string, GridScan | DetailScan>,
  )) {
    if (scan.kind === 'grid') lastScans[pid] = scan;
    else {
      migrated = true;
      detailScans[pid] = { ...detailScans[pid], [scan.listing.listingId]: scan };
    }
  }
  if (migrated) {
    patch.lastScans = lastScans;
    patch.detailScans = detailScans;
  }
  // Before pageMarks existed the page showed the last grid scan; seed from it so
  // those marks don't disappear on upgrade.
  let pageMarks = raw.pageMarks;
  if (!pageMarks) {
    pageMarks = Object.fromEntries(
      Object.entries(lastScans).map(([pid, scan]) => [pid, marksFromScan(scan)]),
    );
    patch.pageMarks = pageMarks;
  } else if (
    Object.values(pageMarks).some((m) => Object.values(m).some((v) => typeof v === 'string'))
  ) {
    // An earlier build stored bare verdict strings.
    pageMarks = Object.fromEntries(
      Object.entries(pageMarks).map(([pid, m]) => [
        pid,
        Object.fromEntries(Object.entries(m).map(([id, v]) => [id, normalizePageMark(v)])),
      ]),
    );
    patch.pageMarks = pageMarks;
  }
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);

  return { settings, profiles, listings, lastScans, detailScans, pageMarks };
}

// ---------- Settings ----------

export async function getSettings(): Promise<AppSettings> {
  return { ...DEFAULT_SETTINGS, ...(await getKey('settings')) };
}

export async function updateSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  return withStorageLock(async () => {
    const next = { ...(await getSettings()), ...partial };
    await setKey('settings', next);
    return next;
  });
}

// ---------- Profiles ----------

export async function getProfiles(): Promise<SearchProfile[]> {
  return (await getKey('profiles')) ?? DEFAULT_PROFILES;
}

export function newProfileId(): string {
  return `profile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function upsertProfile(profile: SearchProfile): Promise<void> {
  return withStorageLock(async () => {
    const profiles = await getProfiles();
    const idx = profiles.findIndex((p) => p.id === profile.id);
    const next = [...profiles];
    if (idx >= 0) next[idx] = profile;
    else next.push(profile);
    await setKey('profiles', next);
  });
}

/** Deletes a profile along with its scoped listings and last scan. */
export async function deleteProfile(profileId: string): Promise<void> {
  return withStorageLock(async () => {
    const [profiles, listings, lastScans, detailScans, pageMarks, settings] = await Promise.all([
      getProfiles(),
      getListingsMap(),
      getKey('lastScans'),
      getKey('detailScans'),
      getKey('pageMarks'),
      getSettings(),
    ]);
    const remaining = profiles.filter((p) => p.id !== profileId);
    if (!remaining.length) throw new Error('At least one Search Profile is required.');
    const { [profileId]: _l, ...restListings } = listings;
    const { [profileId]: _s, ...restScans } = lastScans ?? {};
    const { [profileId]: _d, ...restDetails } = detailScans ?? {};
    const { [profileId]: _m, ...restMarks } = pageMarks ?? {};
    await chrome.storage.local.set({
      profiles: remaining,
      listings: restListings,
      lastScans: restScans,
      detailScans: restDetails,
      pageMarks: restMarks,
      settings:
        settings.activeProfileId === profileId
          ? { ...settings, activeProfileId: remaining[0].id }
          : settings,
    });
  });
}

// ---------- Listings (scoped per profile) ----------

export async function getListingsMap(): Promise<ProfileListingsMap> {
  return (await getKey('listings')) ?? {};
}

export async function getProfileListings(
  profileId: string,
): Promise<Record<string, ListingRecord>> {
  return (await getListingsMap())[profileId] ?? {};
}

export async function putListing(profileId: string, record: ListingRecord): Promise<void> {
  return withStorageLock(async () => {
    const map = await getListingsMap();
    const existing = map[profileId]?.[record.listingId];
    map[profileId] = {
      ...map[profileId],
      // Keep user notes when a listing changes status.
      [record.listingId]: { ...existing, ...record, updatedAt: Date.now() },
    };
    await setKey('listings', map);
  });
}

export async function updateListing(
  profileId: string,
  listingId: string,
  partial: Partial<ListingRecord>,
): Promise<void> {
  return withStorageLock(async () => {
    const map = await getListingsMap();
    const existing = map[profileId]?.[listingId];
    if (!existing) return;
    map[profileId] = {
      ...map[profileId],
      [listingId]: { ...existing, ...partial, updatedAt: Date.now() },
    };
    await setKey('listings', map);
  });
}

export async function removeListing(profileId: string, listingId: string): Promise<void> {
  return withStorageLock(async () => {
    const map = await getListingsMap();
    if (!map[profileId]?.[listingId]) return;
    const { [listingId]: _removed, ...rest } = map[profileId];
    map[profileId] = rest;
    await setKey('listings', map);
  });
}

// ---------- Last scan ----------

export async function setLastScan(profileId: string, scan: GridScan): Promise<void> {
  return withStorageLock(async () => {
    const scans = (await getKey('lastScans')) ?? {};
    await setKey('lastScans', { ...scans, [profileId]: scan });
  });
}

// ---------- Page marks ----------

const MAX_PAGE_MARKS_PER_PROFILE = 2000;

/** Accepts both the current shape and the bare verdict string an earlier build stored. */
export function normalizePageMark(v: PageMark | string): PageMark {
  return typeof v === 'string' ? { verdict: v === 'match' ? 'match' : 'rejected' } : v;
}

function marksFromScan(scan: GridScan): Record<string, PageMark> {
  const marks: Record<string, PageMark> = {};
  for (const r of scan.rejected ?? []) marks[r.id] = { verdict: 'rejected', reason: r.reason };
  for (const m of scan.matches) marks[m.id] = { verdict: 'match', reason: m.reason };
  return marks;
}

/** Adds a grid scan's verdicts to the profile's page marks (newest verdict wins). */
export async function addPageMarks(profileId: string, scan: GridScan): Promise<void> {
  return withStorageLock(async () => {
    const all = (await getKey('pageMarks')) ?? {};
    const fresh = marksFromScan(scan);
    // Re-insert rescanned ids at the end so the oldest marks are the ones trimmed.
    const kept = Object.entries(all[profileId] ?? {}).filter(([id]) => !(id in fresh));
    const merged = [...kept, ...Object.entries(fresh)].slice(-MAX_PAGE_MARKS_PER_PROFILE);
    await setKey('pageMarks', { ...all, [profileId]: Object.fromEntries(merged) });
  });
}

export async function clearPageMarks(profileId: string): Promise<void> {
  return withStorageLock(async () => {
    const all = (await getKey('pageMarks')) ?? {};
    const { [profileId]: _cleared, ...rest } = all;
    await setKey('pageMarks', rest);
  });
}

const MAX_DETAIL_SCANS_PER_PROFILE = 50;

export async function setDetailScan(profileId: string, scan: DetailScan): Promise<void> {
  return withStorageLock(async () => {
    const all = (await getKey('detailScans')) ?? {};
    const forProfile = { ...all[profileId], [scan.listing.listingId]: scan };
    // Keep only the most recent analyses so storage doesn't grow without bound.
    const kept = Object.values(forProfile)
      .sort((a, b) => b.scannedAt - a.scannedAt)
      .slice(0, MAX_DETAIL_SCANS_PER_PROFILE);
    await setKey('detailScans', {
      ...all,
      [profileId]: Object.fromEntries(kept.map((s) => [s.listing.listingId, s])),
    });
  });
}

// ---------- Change subscription ----------

export function onStorageChange(
  keys: (keyof StorageSchema)[],
  callback: () => void,
): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== 'local') return;
    if (keys.some((k) => k in changes)) callback();
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
