import type {
  AppSettings,
  DetailScan,
  GridScan,
  ListingRecord,
  ProfileListingsMap,
  SearchProfile,
  StorageSchema,
} from '../types';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-4-5';

export const GEMINI_MODEL_OPTIONS = ['gemini-2.5-flash', 'gemini-2.5-pro'];
export const CLAUDE_MODEL_OPTIONS = ['claude-haiku-4-5', 'claude-sonnet-4-6'];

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

/** Seeds defaults on first run and returns a complete snapshot. */
export async function loadAll(): Promise<StorageSchema> {
  const raw = (await chrome.storage.local.get([
    'settings',
    'profiles',
    'listings',
    'lastScans',
    'detailScans',
  ])) as Partial<StorageSchema>;

  const patch: Partial<StorageSchema> = {};
  const profiles = raw.profiles?.length ? raw.profiles : DEFAULT_PROFILES;
  if (!raw.profiles?.length) patch.profiles = profiles;

  const settings: AppSettings = { ...DEFAULT_SETTINGS, ...raw.settings };
  if (!profiles.some((p) => p.id === settings.activeProfileId)) {
    settings.activeProfileId = profiles[0].id;
  }
  if (!raw.settings || raw.settings.activeProfileId !== settings.activeProfileId) {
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
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);

  return { settings, profiles, listings, lastScans, detailScans };
}

// ---------- Settings ----------

export async function getSettings(): Promise<AppSettings> {
  return { ...DEFAULT_SETTINGS, ...(await getKey('settings')) };
}

export async function updateSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const next = { ...(await getSettings()), ...partial };
  await setKey('settings', next);
  return next;
}

// ---------- Profiles ----------

export async function getProfiles(): Promise<SearchProfile[]> {
  return (await getKey('profiles')) ?? DEFAULT_PROFILES;
}

export function newProfileId(): string {
  return `profile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function upsertProfile(profile: SearchProfile): Promise<void> {
  const profiles = await getProfiles();
  const idx = profiles.findIndex((p) => p.id === profile.id);
  const next = [...profiles];
  if (idx >= 0) next[idx] = profile;
  else next.push(profile);
  await setKey('profiles', next);
}

/** Deletes a profile along with its scoped listings and last scan. */
export async function deleteProfile(profileId: string): Promise<void> {
  const [profiles, listings, lastScans, detailScans, settings] = await Promise.all([
    getProfiles(),
    getListingsMap(),
    getKey('lastScans'),
    getKey('detailScans'),
    getSettings(),
  ]);
  const remaining = profiles.filter((p) => p.id !== profileId);
  if (!remaining.length) throw new Error('At least one Search Profile is required.');
  const { [profileId]: _l, ...restListings } = listings;
  const { [profileId]: _s, ...restScans } = lastScans ?? {};
  const { [profileId]: _d, ...restDetails } = detailScans ?? {};
  await chrome.storage.local.set({
    profiles: remaining,
    listings: restListings,
    lastScans: restScans,
    detailScans: restDetails,
    settings:
      settings.activeProfileId === profileId
        ? { ...settings, activeProfileId: remaining[0].id }
        : settings,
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
  const map = await getListingsMap();
  const existing = map[profileId]?.[record.listingId];
  map[profileId] = {
    ...map[profileId],
    // Keep user notes when a listing changes status.
    [record.listingId]: { ...existing, ...record, updatedAt: Date.now() },
  };
  await setKey('listings', map);
}

export async function updateListing(
  profileId: string,
  listingId: string,
  partial: Partial<ListingRecord>,
): Promise<void> {
  const map = await getListingsMap();
  const existing = map[profileId]?.[listingId];
  if (!existing) return;
  map[profileId] = {
    ...map[profileId],
    [listingId]: { ...existing, ...partial, updatedAt: Date.now() },
  };
  await setKey('listings', map);
}

export async function removeListing(profileId: string, listingId: string): Promise<void> {
  const map = await getListingsMap();
  if (!map[profileId]?.[listingId]) return;
  const { [listingId]: _removed, ...rest } = map[profileId];
  map[profileId] = rest;
  await setKey('listings', map);
}

// ---------- Last scan ----------

export async function setLastScan(profileId: string, scan: GridScan): Promise<void> {
  const scans = (await getKey('lastScans')) ?? {};
  await setKey('lastScans', { ...scans, [profileId]: scan });
}

const MAX_DETAIL_SCANS_PER_PROFILE = 50;

export async function setDetailScan(profileId: string, scan: DetailScan): Promise<void> {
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
