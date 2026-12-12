import type { DetailExtraction, ScanCandidate, SearchProfile } from '../../types';

/** JSON Schema subset understood by both Claude structured outputs and Gemini. */
export interface JsonSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  description?: string;
  enum?: string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  additionalProperties?: boolean;
}

export interface PromptRequest {
  system: string;
  user: string;
  schema: JsonSchema;
  maxOutputTokens: number;
}

function profilePayload(profile: SearchProfile) {
  return {
    prompt: profile.prompt,
    mustHaves: profile.mustHaves?.trim() || undefined,
    dealbreakers: profile.dealbreakers?.trim() || undefined,
  };
}

// ---------- Grid scan ----------

export const GRID_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['matches', 'rejected'],
  properties: {
    matches: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'confidence', 'reason', 'specs'],
        properties: {
          id: { type: 'string', description: 'The candidate id, copied exactly.' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          reason: { type: 'string', description: 'One sentence: why it fits, plus any caveat.' },
          specs: {
            type: 'array',
            description: 'Short specs inferred from the listing text, e.g. "29er", "carbon".',
            items: { type: 'string' },
          },
        },
      },
    },
    rejected: {
      type: 'array',
      description: 'Every candidate NOT in "matches", each with a short reason.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'reason'],
        properties: {
          id: { type: 'string', description: 'The candidate id, copied exactly.' },
          reason: {
            type: 'string',
            description: 'Why it does not fit: 2-4 words, at most 25 characters, e.g. "Size M", "Alloy frame", "Over budget".',
          },
        },
      },
    },
  },
};

const GRID_SYSTEM = `You are a sharp, efficient shopping assistant screening Facebook Marketplace listing cards for a buyer.

You receive the buyer's search profile (goal prompt, must-haves, dealbreakers) and a list of candidate cards. Each card only has short visible text: title (often truncated), price (a second price is the original/crossed-out price), and location.

Rules:
- Put candidates that plausibly match the buyer's goal in "matches"; an empty "matches" array is fine.
- Put EVERY other candidate in "rejected" with a terse reason of 2-4 words, at most 25 characters. It is shown on a small card, so name only the deciding fact, with no filler like "Hit dealbreaker:", "buyer wants" or "not a match". Good: "Size M", "Alloy frame", "Over budget", "Gravel bike", "Kids' bike", "Full suspension", "Size unknown, pricey". Every candidate id must appear exactly once, in either list.
- Never put a candidate that clearly hits a dealbreaker in "matches".
- "confidence": high = clearly matches the goal and must-haves; medium = likely but key info missing; low = long shot worth a look.
- "reason": one concise sentence, mention price fit and the key caveat (e.g. truncated title, size unknown).
- "specs": up to 4 short specs inferred from the text (brand, size, material, year...). Empty array if none.
- Copy each "id" exactly as given.
- Respond with JSON only, shaped as {"matches":[{"id":"...","confidence":"high|medium|low","reason":"...","specs":["..."]}],"rejected":[{"id":"...","reason":"..."}]}.`;

export function buildGridPrompt(
  profile: SearchProfile,
  candidates: ScanCandidate[],
): PromptRequest {
  // Only ids and visible text go to the model; URLs and images never leave the extension.
  const payload = {
    profile: profilePayload(profile),
    candidates: candidates.map((c) => ({ id: c.listingId, text: c.rawLines })),
  };
  return {
    system: GRID_SYSTEM,
    user: JSON.stringify(payload),
    schema: GRID_SCHEMA,
    maxOutputTokens: Math.min(8192, 1024 + candidates.length * 130),
  };
}

// ---------- Detail analysis ----------

export const DETAIL_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'summary', 'pros', 'redFlags', 'sellerQuestions'],
  properties: {
    verdict: { type: 'string', enum: ['strong_match', 'potential_match', 'pass'] },
    summary: { type: 'string', description: 'Two sentences at most.' },
    pros: { type: 'array', items: { type: 'string' } },
    redFlags: { type: 'array', items: { type: 'string' } },
    sellerQuestions: { type: 'array', items: { type: 'string' } },
  },
};

const DETAIL_SYSTEM = `You are an experienced, skeptical buyer's advisor evaluating one Facebook Marketplace listing against a buyer's search profile.

You receive the buyer's profile (goal prompt, must-haves, dealbreakers) and the listing text the buyer selected on the page (title, price, description, seller-provided specs; it may include some page noise — ignore it).

Return JSON only:
- "verdict": "strong_match" (meets the goal and must-haves, no dealbreakers), "potential_match" (promising but key facts missing or minor concerns), or "pass" (hits a dealbreaker or clearly wrong).
- "summary": at most two sentences.
- "pros": criteria this listing clearly meets (short bullet phrases).
- "redFlags": concerns, dealbreakers, or important missing info (e.g. "Frame size not listed—ask seller").
- "sellerQuestions": 1–2 concise, friendly questions to send the seller that resolve the biggest unknowns.
Base every claim on the provided text; say "not stated" rather than guessing.`;

export function buildDetailPrompt(
  profile: SearchProfile,
  detail: DetailExtraction,
): PromptRequest {
  const payload = {
    profile: profilePayload(profile),
    listing: {
      id: detail.listingId,
      title: detail.title,
      price: detail.price,
      text: detail.text,
    },
  };
  return {
    system: DETAIL_SYSTEM,
    user: JSON.stringify(payload),
    schema: DETAIL_SCHEMA,
    maxOutputTokens: 2048,
  };
}
