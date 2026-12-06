export type AIErrorKind =
  | 'missing_key'
  | 'auth'
  | 'quota'
  | 'overloaded'
  | 'network'
  | 'bad_request'
  | 'blocked'
  | 'bad_response'
  | 'api';

export class AIError extends Error {
  constructor(
    public readonly kind: AIErrorKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'AIError';
  }
}

export function toUserMessage(err: unknown): string {
  if (err instanceof AIError) return err.message;
  if (err instanceof Error) return err.message;
  return String(err);
}

/** Wraps fetch so network failures surface as a typed AIError. */
export async function safeFetch(url: string, init: RequestInit, provider: string): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    throw new AIError(
      'network',
      `Could not reach ${provider}. Check your internet connection and try again. (${String(err)})`,
    );
  }
}

/** Lenient JSON parse: strips ``` fences and surrounding prose if present. */
export function parseJsonLoose(text: string, provider: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new AIError('bad_response', `${provider} returned a response that was not valid JSON.`);
  }
}
