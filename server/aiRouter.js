/**
 * aiRouter.js
 *
 * Centralized Ollama / Gemini AI routing with Cloudflare Tunnel support:
 * 1. AI_MODE === 'local' -> always try OLLAMA_BASE_URL first (even on Vercel).
 * 2. AI_MODE === 'cloud' -> skip Ollama and call Gemini directly.
 * 3. AI_MODE === 'auto' (or unset) -> try OLLAMA_BASE_URL when set to a public
 *    HTTPS tunnel URL or running locally (!process.env.VERCEL); otherwise use Gemini.
 *
 * Automatically falls back to Gemini on tunnel/network/502/503/530/timeout errors.
 */

import { generateGeminiJson, getCloudApiKey } from './geminiFallback.js';

export const OLLAMA_TIMEOUT_MS = 20000;
export const VERCEL_OLLAMA_TIMEOUT_MS = 3500;

export function sanitizeBaseUrl(url) {
  return String(url || '')
    .trim()
    .replace(/^[\[\(<"']+/, '')
    .replace(/[\]\)>"']+$/, '')
    .trim()
    .replace(/\/+$/, '');
}

export function getAiConfig() {
  const rawMode = String(process.env.AI_MODE || 'auto').trim().toLowerCase();
  const aiMode = rawMode === 'local' || rawMode === 'cloud' ? rawMode : 'auto';
  const ollamaBaseUrl = sanitizeBaseUrl(
    process.env.OLLAMA_BASE_URL || process.env.OLLAMA_HOST || 'http://localhost:11434'
  );
  const localModel = String(process.env.LOCAL_MODEL || '').trim();
  const isVercel = Boolean(process.env.VERCEL);
  const isPublicHttpsTunnel = /^https:\/\/(?!localhost\b|127\.0\.0\.1\b)/i.test(ollamaBaseUrl);
  const hasCloudKey = Boolean(getCloudApiKey());

  return {
    aiMode,
    ollamaBaseUrl,
    localModel,
    isVercel,
    isPublicHttpsTunnel,
    hasCloudKey
  };
}

export function shouldTryOllama(config = getAiConfig()) {
  if (config.aiMode === 'local') return true;
  if (config.aiMode === 'cloud') return false;
  // auto: use Ollama if public HTTPS tunnel URL is set OR running locally
  return config.isPublicHttpsTunnel || !config.isVercel;
}

export async function callOllamaJson({
  endpoint = '/api/generate',
  model,
  prompt,
  messages,
  temperature = 0.2,
  timeoutMs = OLLAMA_TIMEOUT_MS,
  allowTextFallback = false
}) {
  const config = getAiConfig();
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = `${config.ollamaBaseUrl}${cleanEndpoint}`;

  const body =
    cleanEndpoint === '/api/chat'
      ? {
          model,
          messages,
          stream: false,
          format: 'json',
          options: { temperature, top_p: 0.9 }
        }
      : {
          model,
          prompt,
          stream: false,
          format: 'json'
        };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const errSnippet = await res.text().catch(() => '');
    throw new Error(`Ollama/Tunnel (${model}) HTTP ${res.status}: ${errSnippet.slice(0, 120)}`);
  }

  const data = await res.json();
  const rawContent =
    cleanEndpoint === '/api/chat' ? data?.message?.content || '' : data?.response || '';
  const cleaned = rawContent.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch (parseErr) {
    if (allowTextFallback && rawContent.trim()) {
      return { _rawText: rawContent.trim() };
    }
    throw parseErr;
  }
}

/**
 * Routes an AI JSON request through Ollama (trying candidate models in order)
 * and automatically falls back to Gemini if Ollama/tunnel fails or is skipped.
 */
export async function routeAiJson({
  ollamaModels = [],
  ollamaEndpoint = '/api/generate',
  ollamaPrompt,
  ollamaMessages,
  geminiSystemPrompt,
  geminiUserPrompt,
  geminiHistory = [],
  temperature = 0.2,
  timeoutMs = OLLAMA_TIMEOUT_MS,
  preserveModelOrder = false,
  allowTextFallback = false
}) {
  const config = getAiConfig();

  if (shouldTryOllama(config)) {
    const models =
      !preserveModelOrder && config.localModel
        ? [config.localModel, ...ollamaModels.filter((m) => m !== config.localModel)]
        : ollamaModels;
    const effectiveTimeoutMs = config.isVercel
      ? Math.min(timeoutMs, VERCEL_OLLAMA_TIMEOUT_MS)
      : timeoutMs;

    for (const model of models) {
      try {
        const data = await callOllamaJson({
          endpoint: ollamaEndpoint,
          model,
          prompt: ollamaPrompt,
          messages: ollamaMessages,
          temperature,
          timeoutMs: effectiveTimeoutMs,
          allowTextFallback
        });
        if (data && typeof data === 'object') {
          return { data, provider: 'ollama', model };
        }
      } catch (err) {
        console.warn(`⚠️ Ollama (${model}) unavailable at ${config.ollamaBaseUrl}:`, err.message);
        // Only try the next model if this specific model wasn't found (HTTP 404);
        // on timeout / network / tunnel 502/503/530 errors, fail fast to Gemini/fallback.
        if (!/HTTP 404\b/.test(err.message)) {
          break;
        }
      }
    }
  }

  if (config.hasCloudKey) {
    try {
      const data = await generateGeminiJson({
        systemPrompt: geminiSystemPrompt,
        userPrompt: geminiUserPrompt,
        history: geminiHistory,
        temperature
      });
      if (data && typeof data === 'object') {
        return { data, provider: 'gemini', model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite' };
      }
    } catch (geminiErr) {
      console.warn('⚠️ Gemini cloud fallback unavailable:', geminiErr.message);
    }
  }

  return null;
}

export async function checkOllamaHealth() {
  const config = getAiConfig();
  if (!shouldTryOllama(config)) return false;

  try {
    const res = await fetch(`${config.ollamaBaseUrl}/api/tags`, {
      signal: AbortSignal.timeout(3000)
    });
    return res.ok;
  } catch {
    return false;
  }
}
