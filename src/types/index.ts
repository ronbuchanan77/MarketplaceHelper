// ---------- Persisted data (chrome.storage.local) ----------

export type AIProvider = 'gemini' | 'claude';

/** How listing cards are laid out on the Marketplace page. */
export type PageLayout = 'normal' | 'compact' | 'rows';

export interface AppSettings {
  activeProvider: AIProvider;
  geminiApiKey?: string;
  geminiModel: string; // default: 'gemini-2.5-flash'
  claudeApiKey?: string;
  claudeModel: string; // default: 'claude-haiku-4-5'
  activeProfileId: string;
  dimDiscardedOnPage: boolean; // default: true
  pageLayout: PageLayout; // default: 'normal'
}

export interface SearchProfile {
  id: string;
  name: string;
  prompt: string;
  mustHaves?: string;
  dealbreakers?: string;
  createdAt: number;
  updatedAt: number;
}

export type ListingStatus = 'shortlisted' | 'discarded';

export interface ListingRecord {
  listingId: string;
  url: string;
  title: string;
  price: string;
  location?: string;
  status: ListingStatus;
  aiSummary?: string;
  userNotes?: string;
  updatedAt: number;
}

// Keyed by profileId -> listingId -> ListingRecord
export type ProfileListingsMap = Record<string, Record<string, ListingRecord>>;

// ---------- Extraction ----------

export interface SelectionRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type ScanMode = 'grid' | 'detail';
export type PageType = 'grid' | 'detail' | 'other';

/** A listing card extracted from the Marketplace grid. */
export interface ScanCandidate {
  listingId: string;
  url: string;
  title: string;
  price: string;
  originalPrice?: string;
  location?: string;
  /** All visible card lines joined with " | " (fallback for the LLM). */
  rawLines: string;
}

/** Text extracted from a listing detail page. */
export interface DetailExtraction {
  listingId: string;
  url: string;
  title: string;
  price: string;
  location?: string;
  text: string;
  truncated: boolean;
}

// ---------- AI results ----------

export type Confidence = 'high' | 'medium' | 'low';

export interface GridMatch {
  id: string;
  confidence: Confidence;
  reason: string;
  specs: string[];
}

export interface MatchResult extends GridMatch {
  candidate: ScanCandidate;
}

/** A scanned listing the AI judged not to fit, with a short reason. */
export interface GridRejection {
  id: string;
  reason: string;
}

export interface RejectedResult extends GridRejection {
  candidate: ScanCandidate;
}

export interface GridScanResult {
  matches: GridMatch[];
  rejected: GridRejection[];
}

export type Verdict = 'strong_match' | 'potential_match' | 'pass';

export interface DetailAnalysis {
  verdict: Verdict;
  summary: string;
  pros: string[];
  redFlags: string[];
  sellerQuestions: string[];
}

export interface GridScan {
  kind: 'grid';
  scannedAt: number;
  provider: AIProvider;
  model: string;
  scannedCount: number;
  skippedDiscarded: number;
  matches: MatchResult[];
  /** Listings the AI rejected, with reasons. Missing on scans saved before this existed. */
  rejected?: RejectedResult[];
}

export interface DetailScan {
  kind: 'detail';
  scannedAt: number;
  provider: AIProvider;
  model: string;
  listing: DetailExtraction;
  analysis: DetailAnalysis;
}

export type PageVerdict = 'match' | 'rejected';

/** The AI's verdict on a listing, as marked on the Marketplace page. */
export interface PageMark {
  verdict: PageVerdict;
  /** The AI's reason. Shown on the card for rejected listings; saved as the
   *  listing's AI summary when it is discarded from the page. */
  reason?: string;
}

export interface StorageSchema {
  settings: AppSettings;
  profiles: SearchProfile[];
  listings: ProfileListingsMap;
  /** Most recent grid scan, per profile. Detail analyses never replace it. */
  lastScans: Record<string, GridScan>;
  /** Detail analyses, per profile -> listingId (most recent ones kept). */
  detailScans: Record<string, Record<string, DetailScan>>;
  /**
   * Page marks per profile -> listingId. Every grid scan adds to these (a rescan
   * overwrites a listing's verdict) until the user clears them.
   */
  pageMarks: Record<string, Record<string, PageMark>>;
}
