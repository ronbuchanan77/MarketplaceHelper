import type {
  AppSettings,
  Confidence,
  DetailAnalysis,
  DetailExtraction,
  GridMatch,
  GridRejection,
  GridScanResult,
  ScanCandidate,
  SearchProfile,
  Verdict,
} from '../../types';
import { callClaude } from './claude';
import { AIError } from './errors';
import { callGemini } from './gemini';
import { buildDetailPrompt, buildGridPrompt, type PromptRequest } from './prompts';

export { AIError, toUserMessage } from './errors';

export function activeModel(settings: AppSettings): string {
  return settings.activeProvider === 'gemini' ? settings.geminiModel : settings.claudeModel;
}

function callProvider(settings: AppSettings, req: PromptRequest): Promise<unknown> {
  return settings.activeProvider === 'gemini'
    ? callGemini(settings.geminiApiKey, settings.geminiModel, req)
    : callClaude(settings.claudeApiKey, settings.claudeModel, req);
}

const strArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];

const CONFIDENCES: Confidence[] = ['high', 'medium', 'low'];
const VERDICTS: Verdict[] = ['strong_match', 'potential_match', 'pass'];

export async function runGridScan(
  settings: AppSettings,
  profile: SearchProfile,
  candidates: ScanCandidate[],
): Promise<GridScanResult> {
  const raw = (await callProvider(settings, buildGridPrompt(profile, candidates))) as {
    matches?: unknown;
    rejected?: unknown;
  };
  if (!raw || !Array.isArray(raw.matches)) {
    throw new AIError('bad_response', 'The AI response did not contain a "matches" list.');
  }
  const validIds = new Set(candidates.map((c) => c.listingId));
  const seen = new Set<string>();
  const out: GridMatch[] = [];
  for (const m of raw.matches as Record<string, unknown>[]) {
    const id = String(m?.id ?? '');
    // Drop hallucinated or duplicate ids.
    if (!validIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    const confidence = CONFIDENCES.includes(m.confidence as Confidence)
      ? (m.confidence as Confidence)
      : 'medium';
    out.push({
      id,
      confidence,
      reason: typeof m.reason === 'string' ? m.reason : '',
      specs: strArray(m.specs).slice(0, 6),
    });
  }
  const rank = { high: 0, medium: 1, low: 2 } as const;
  out.sort((a, b) => rank[a.confidence] - rank[b.confidence]);

  // Every scanned listing that is not a match gets a rejection reason, in scan order.
  const reasons = new Map<string, string>();
  if (Array.isArray(raw.rejected)) {
    for (const r of raw.rejected as Record<string, unknown>[]) {
      const id = String(r?.id ?? '');
      if (validIds.has(id) && !seen.has(id) && !reasons.has(id) && typeof r.reason === 'string') {
        reasons.set(id, shortReason(r.reason));
      }
    }
  }
  const rejected: GridRejection[] = candidates
    .filter((c) => !seen.has(c.listingId))
    .map((c) => ({ id: c.listingId, reason: reasons.get(c.listingId) || 'No reason given by the AI.' }));

  return { matches: out, rejected };
}

/** Rejection reasons are shown on a small card: keep them to 25 characters, cut at a word. */
const MAX_REASON_CHARS = 25;

export function shortReason(reason: string): string {
  const s = reason.trim().replace(/\s+/g, ' ');
  if (s.length <= MAX_REASON_CHARS) return s;
  const cut = s.slice(0, MAX_REASON_CHARS - 1);
  const atWord = cut.lastIndexOf(' ');
  return `${(atWord >= 8 ? cut.slice(0, atWord) : cut).replace(/[\s,;:.\-]+$/, '')}\u2026`;
}

export async function runDetailAnalysis(
  settings: AppSettings,
  profile: SearchProfile,
  detail: DetailExtraction,
): Promise<DetailAnalysis> {
  const raw = (await callProvider(settings, buildDetailPrompt(profile, detail))) as Record<
    string,
    unknown
  >;
  if (!raw || typeof raw !== 'object' || !VERDICTS.includes(raw.verdict as Verdict)) {
    throw new AIError('bad_response', 'The AI response did not contain a valid verdict.');
  }
  return {
    verdict: raw.verdict as Verdict,
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    pros: strArray(raw.pros),
    redFlags: strArray(raw.redFlags),
    sellerQuestions: strArray(raw.sellerQuestions).slice(0, 2),
  };
}
