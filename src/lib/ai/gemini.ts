import { AIError, parseJsonLoose, safeFetch } from './errors';
import type { JsonSchema, PromptRequest } from './prompts';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Converts our JSON Schema subset to Gemini's OpenAPI-style responseSchema. */
function toGeminiSchema(schema: JsonSchema): Record<string, unknown> {
  const out: Record<string, unknown> = { type: schema.type.toUpperCase() };
  if (schema.description) out.description = schema.description;
  if (schema.enum) {
    out.enum = schema.enum;
    out.format = 'enum';
  }
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (schema.properties) {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([k, v]) => [k, toGeminiSchema(v)]),
    );
    out.propertyOrdering = Object.keys(schema.properties);
  }
  if (schema.required) out.required = schema.required;
  return out;
}

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: string }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; message?: string; status?: string };
}

export async function callGemini(
  apiKey: string | undefined,
  model: string,
  req: PromptRequest,
): Promise<unknown> {
  if (!apiKey?.trim()) {
    throw new AIError('missing_key', 'Add your Gemini API key in Settings to run a scan.');
  }

  const res = await safeFetch(
    `${ENDPOINT}/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey.trim(),
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: 'user', parts: [{ text: req.user }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: toGeminiSchema(req.schema),
          // On 2.5 models thinking tokens count against maxOutputTokens, so leave headroom
          // and keep thinking small: this is a screening task, not deep reasoning.
          maxOutputTokens: Math.max(8192, req.maxOutputTokens * 3),
          ...(/gemini-2\.5-flash/.test(model)
            ? { thinkingConfig: { thinkingBudget: 0 } }
            : /gemini-2\.5-pro/.test(model)
              ? { thinkingConfig: { thinkingBudget: 2048 } }
              : {}),
        },
      }),
    },
    'Gemini',
  );

  const data = (await res.json().catch(() => ({}))) as GeminiResponse;

  if (!res.ok) {
    const msg = data.error?.message ?? res.statusText;
    if (res.status === 429 || data.error?.status === 'RESOURCE_EXHAUSTED') {
      throw new AIError('quota', `Gemini quota or rate limit reached. Wait a moment and retry. (${msg})`, res.status);
    }
    if (res.status === 401 || res.status === 403 || /API key/i.test(msg)) {
      throw new AIError('auth', `Gemini rejected the API key. Check it in Settings. (${msg})`, res.status);
    }
    if (res.status === 503) {
      throw new AIError('overloaded', `Gemini is overloaded right now. Try again shortly. (${msg})`, res.status);
    }
    if (res.status === 400 || res.status === 404) {
      throw new AIError('bad_request', `Gemini request failed: ${msg}`, res.status);
    }
    throw new AIError('api', `Gemini error ${res.status}: ${msg}`, res.status);
  }

  if (data.promptFeedback?.blockReason) {
    throw new AIError('blocked', `Gemini blocked the request (${data.promptFeedback.blockReason}).`);
  }
  const candidate = data.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text) {
    throw new AIError(
      candidate?.finishReason === 'SAFETY' ? 'blocked' : 'bad_response',
      `Gemini returned no content${candidate?.finishReason ? ` (${candidate.finishReason})` : ''}.`,
    );
  }
  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw new AIError('bad_response', 'Gemini ran out of output tokens. Try selecting fewer listings.');
  }
  return parseJsonLoose(text, 'Gemini');
}
