/**
 * geminiFallback.js
 *
 * Shared Gemini Cloud JSON fallback helper used when local Ollama is offline.
 */

export function getCloudApiKey() {
  return process.env.GEMINI_API_KEY || process.env.CLOUD_API_KEY || '';
}

export async function generateGeminiJson({ systemPrompt, userPrompt, history = [], temperature = 0.25 }) {
  const apiKey = getCloudApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY / CLOUD_API_KEY is not configured');
  }

  const primaryModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const candidateModels = [primaryModel, 'gemini-2.5-flash-lite', 'gemini-2.5-flash'].filter(
    (m, idx, arr) => m && arr.indexOf(m) === idx
  );
  const timeoutMs = process.env.VERCEL ? 8500 : 20000;

  const contents = [];
  if (Array.isArray(history)) {
    for (const msg of history.slice(-6)) {
      if (msg && (msg.role === 'user' || msg.role === 'assistant') && typeof msg.content === 'string') {
        contents.push({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.content.slice(0, 1200) }]
        });
      }
    }
  }
  contents.push({
    role: 'user',
    parts: [{ text: String(userPrompt || '').slice(0, 4000) }]
  });

  const payload = {
    contents,
    generationConfig: {
      temperature,
      responseMimeType: 'application/json'
    }
  };

  if (systemPrompt) {
    payload.systemInstruction = {
      parts: [{ text: systemPrompt }]
    };
  }

  let lastErr = null;
  for (const model of candidateModels) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      lastErr = new Error(`Gemini API (${model}) returned ${res.status}: ${errText.slice(0, 180)}`);
      if (res.status === 404 || res.status === 400) {
        continue;
      }
      throw lastErr;
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
    return JSON.parse(cleaned);
  }

  throw lastErr || new Error('Gemini API call failed');
}
