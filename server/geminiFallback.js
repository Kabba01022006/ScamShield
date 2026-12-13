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

  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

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

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API returned ${res.status}: ${errText.slice(0, 180)}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  return JSON.parse(cleaned);
}
