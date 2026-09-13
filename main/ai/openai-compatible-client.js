// main/ai/openai-compatible-client.js
//
// The one place that actually talks to an OpenAI-compatible endpoint.
// script-generator.js, mindmap-generator.js, and topic-expansion-generator.js
// all call this — keeps auth handling, error formatting, and the request
// shape in one place instead of drifting across three copies.

async function callOpenAICompatible({ baseUrl, apiKey, model, system, user, temperature = 0.4 }) {
  const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`OpenAI-compatible request failed (${response.status}): ${body.slice(0, 300)}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('OpenAI-compatible response had no message content');
  }
  return content;
}

module.exports = { callOpenAICompatible };
