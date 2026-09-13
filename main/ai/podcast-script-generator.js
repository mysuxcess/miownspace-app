// main/ai/podcast-script-generator.js

const { buildPodcastScriptPrompt } = require('./podcast-script-prompt');
const { callOpenAICompatible } = require('./openai-compatible-client');
const { extractJson } = require('./json-utils');

function validatePodcastScript(script) {
  const errors = [];
  if (typeof script.title !== 'string' || !script.title.trim()) errors.push('title missing');
  if (typeof script.script !== 'string' || script.script.trim().length < 40) errors.push('script missing or too short');
  if (errors.length) throw new Error(`Podcast script invalid: ${errors.join(', ')}`);
  return script;
}

async function generatePodcastScript({
  topic, targetLengthMinutes, sourcesText, tone, existingScript, rewriteInstructions, baseUrl, apiKey, model,
}) {
  const { system, user } = buildPodcastScriptPrompt({
    topic, targetLengthMinutes, sourcesText, tone, existingScript, rewriteInstructions,
  });

  let lastError = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const userPrompt =
      attempt === 0
        ? user
        : `${user}\n\nYour previous response was not valid JSON matching the schema. ` +
          `Return ONLY the corrected JSON object, nothing else.`;

    try {
      const raw = await callOpenAICompatible({ baseUrl, apiKey, model, system, user: userPrompt });
      const parsed = extractJson(raw, 'object');
      return validatePodcastScript(parsed);
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(`Podcast script generation failed after retry: ${lastError.message}`);
}

module.exports = { generatePodcastScript, validatePodcastScript };
