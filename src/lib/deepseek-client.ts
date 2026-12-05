import { readApiCache, writeApiCache } from '@/lib/cache';
import { isDeepSeekConfigured } from '@/lib/zhihu-client';
import type { DataOrigin } from '@/types/domain';

const DEEPSEEK_BASE_URL =
  process.env.DEEPSEEK_BASE_URL?.trim() || 'https://api.deepseek.com';
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat';

interface DeepSeekChatResponse {
  id?: string;
  model?: string;
  choices?: Array<{
    message?: {
      role?: string;
      content?: string;
    };
  }>;
}

export interface DeepSeekJsonCallOptions<T> {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  cacheNamespace?: string;
  cacheKey?: string;
  cacheTtlSeconds?: number;
  bypassCache?: boolean;
  validate?: (raw: unknown) => T | null;
  fallback: () => T;
}

export interface DeepSeekJsonResult<T> {
  data: T;
  source: DataOrigin;
  model: string;
  error?: string;
  failureKind?: 'unconfigured' | 'network_or_api' | 'invalid_json';
}

function getDeepSeekKey(): string {
  return process.env.DEEPSEEK_API_KEY?.trim() ?? '';
}

/**
 * Resilient JSON extractor that strips code fences and repairs trailing commas.
 */
export function parseStructuredJson(rawContent: string): unknown {
  const trimmed = rawContent.trim();
  if (!trimmed) {
    throw new Error('Empty LLM response content');
  }

  // Strip ```json ... ``` fences if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    // Locate first '{' and last '}'
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const slice = candidate
        .slice(firstBrace, lastBrace + 1)
        .replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(slice);
    }
    throw new Error('Unable to parse JSON object from DeepSeek output');
  }
}

async function requestDeepSeekOnce(params: {
  systemPrompt: string;
  userPrompt: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
}): Promise<{ content: string; model: string }> {
  const apiKey = getDeepSeekKey();
  if (!apiKey) {
    throw new Error('DEEPSEEK_API_KEY is not configured');
  }

  const res = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: DEEPSEEK_MODEL,
      temperature: params.temperature,
      max_tokens: params.maxTokens,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(params.timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`DeepSeek HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const json = (await res.json()) as DeepSeekChatResponse;
  const content = json.choices?.[0]?.message?.content?.trim() ?? '';
  if (!content) {
    throw new Error('DeepSeek returned empty content');
  }

  return {
    content,
    model: json.model || DEEPSEEK_MODEL,
  };
}

interface DeepSeekStreamChunk {
  model?: string;
  choices?: Array<{
    delta?: {
      content?: string;
    };
  }>;
}

/**
 * Stream raw JSON text deltas from DeepSeek API (OpenAI-compatible SSE `stream: true`).
 * Invokes `onDelta(text)` as tokens arrive and returns the complete concatenated content.
 */
export async function streamDeepSeekJsonText(params: {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  onDelta?: (delta: string) => void;
}): Promise<{ content: string; model: string }> {
  const apiKey = getDeepSeekKey();
  if (!apiKey) {
    throw new Error('DEEPSEEK_API_KEY is not configured');
  }

  const res = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: DEEPSEEK_MODEL,
      temperature: params.temperature ?? 0.3,
      max_tokens: params.maxTokens ?? 3200,
      stream: true,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(params.timeoutMs ?? 48000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`DeepSeek stream HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  if (!res.body) {
    throw new Error('DeepSeek stream response has no body');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let sseBuffer = '';
  let fullContent = '';
  let resolvedModel = DEEPSEEK_MODEL;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    sseBuffer += decoder.decode(value, { stream: true });

    const lines = sseBuffer.split(/\r?\n/);
    sseBuffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      try {
        const parsed = JSON.parse(dataStr) as DeepSeekStreamChunk;
        if (parsed.model) resolvedModel = parsed.model;
        const delta = parsed.choices?.[0]?.delta?.content ?? '';
        if (delta) {
          fullContent += delta;
          params.onDelta?.(delta);
        }
      } catch {
        // Ignore partial keepalive/comment lines
      }
    }
  }

  if (!fullContent.trim()) {
    throw new Error('DeepSeek stream returned empty content');
  }

  return { content: fullContent, model: resolvedModel };
}

/**
 * Call DeepSeek API in structured JSON mode with local file cache,
 * automatic retry on malformed JSON, and deterministic domain fallback.
 */
export async function callDeepSeekJson<T>(
  options: DeepSeekJsonCallOptions<T>
): Promise<DeepSeekJsonResult<T>> {
  const {
    systemPrompt,
    userPrompt,
    temperature = 0.35,
    maxTokens = 2400,
    timeoutMs = 38000,
    cacheNamespace,
    cacheKey,
    cacheTtlSeconds = 86400,
    bypassCache = false,
    validate,
    fallback,
  } = options;

  if (cacheNamespace && cacheKey) {
    const cached = readApiCache<T>(cacheNamespace, cacheKey, bypassCache);
    if (cached) {
      return {
        data: cached,
        source: 'cache',
        model: DEEPSEEK_MODEL,
      };
    }
  }

  if (!isDeepSeekConfigured()) {
    return {
      data: fallback(),
      source: 'degraded',
      model: 'local-fallback',
      error: 'DEEPSEEK_API_KEY not configured',
      failureKind: 'unconfigured',
    };
  }

  let lastError = '';
  let lastFailureKind: 'network_or_api' | 'invalid_json' = 'network_or_api';
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const promptSuffix =
        attempt === 2
          ? '\n\n【重要重试修正指令】请严格只输出一个合法的 JSON 对象，不要包含任何 Markdown 代码块以外的解释文字，确保所有必填字段齐全。'
          : '';

      const { content, model } = await requestDeepSeekOnce({
        systemPrompt,
        userPrompt: `${userPrompt}${promptSuffix}`,
        temperature: attempt === 1 ? temperature : Math.max(0.1, temperature - 0.15),
        maxTokens,
        timeoutMs,
      });

      const parsed = parseStructuredJson(content);
      const validated = validate ? validate(parsed) : (parsed as T);
      if (!validated) {
        lastFailureKind = 'invalid_json';
        throw new Error('DeepSeek JSON schema validation failed');
      }

      if (cacheNamespace && cacheKey) {
        writeApiCache(cacheNamespace, cacheKey, validated, cacheTtlSeconds);
      }

      return {
        data: validated,
        source: 'live',
        model,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (
        lastError.includes('JSON') ||
        lastError.includes('schema validation')
      ) {
        lastFailureKind = 'invalid_json';
      } else {
        lastFailureKind = 'network_or_api';
      }
    }
  }

  const fallbackData = fallback();
  return {
    data: fallbackData,
    source: 'degraded',
    model: 'local-fallback',
    error: lastError,
    failureKind: lastFailureKind,
  };
}
