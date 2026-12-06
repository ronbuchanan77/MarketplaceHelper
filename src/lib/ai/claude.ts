import { AIError, parseJsonLoose, safeFetch } from './errors';
import type { PromptRequest } from './prompts';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';

interface ClaudeResponse {
  content?: { type: string; text?: string }[];
  stop_reason?: string;
  error?: { type?: string; message?: string };
}

async function post(apiKey: string, body: Record<string, unknown>) {
  const res = await safeFetch(
    ENDPOINT,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
    },
    'Claude',
  );
  const data = (await res.json().catch(() => ({}))) as ClaudeResponse;
  return { res, data };
}

export async function callClaude(
  apiKey: string | undefined,
  model: string,
  req: PromptRequest,
): Promise<unknown> {
  if (!apiKey?.trim()) {
    throw new AIError('missing_key', 'Add your Claude API key in Settings to run a scan.');
  }
  const key = apiKey.trim();

  const base = {
    model,
    // Headroom for models that think before answering.
    max_tokens: Math.max(4096, req.maxOutputTokens * 2),
    system: req.system,
    messages: [{ role: 'user', content: req.user }],
  };

  // Structured outputs constrain the reply to our schema. If a (custom) model
  // rejects output_config, retry once relying on the prompt + lenient parsing.
  let { res, data } = await post(key, {
    ...base,
    output_config: { format: { type: 'json_schema', schema: req.schema } },
  });
  if (res.status === 400 && /output_config|json_schema|format/i.test(data.error?.message ?? '')) {
    ({ res, data } = await post(key, base));
  }

  if (!res.ok) {
    const msg = data.error?.message ?? res.statusText;
    switch (res.status) {
      case 401:
      case 403:
        throw new AIError('auth', `Claude rejected the API key. Check it in Settings. (${msg})`, res.status);
      case 429:
        throw new AIError('quota', `Claude rate limit or quota reached. Wait a moment and retry. (${msg})`, res.status);
      case 529:
        throw new AIError('overloaded', 'Claude is overloaded right now. Try again shortly.', res.status);
      case 400:
      case 404:
        throw new AIError('bad_request', `Claude request failed: ${msg}`, res.status);
      default:
        throw new AIError('api', `Claude error ${res.status}: ${msg}`, res.status);
    }
  }

  if (data.stop_reason === 'refusal') {
    throw new AIError('blocked', 'Claude declined to answer this request.');
  }
  if (data.stop_reason === 'max_tokens') {
    throw new AIError('bad_response', 'Claude ran out of output tokens. Try selecting fewer listings.');
  }
  const text = (data.content ?? [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('');
  if (!text) throw new AIError('bad_response', 'Claude returned no text content.');
  return parseJsonLoose(text, 'Claude');
}
