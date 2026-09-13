// main/ai/topic-expansion-generator.js

const { buildTopicExpansionPrompt } = require('./topic-expansion-prompt');
const { callOpenAICompatible } = require('./openai-compatible-client');
const { extractJson } = require('./json-utils');

function validateExpansion(expansion) {
  const errors = [];
  if (typeof expansion.title !== 'string' || !expansion.title.trim()) errors.push('title missing');
  if (typeof expansion.body !== 'string' || expansion.body.trim().length < 40) {
    errors.push('body missing or too short');
  }
  if (typeof expansion.basedOnSources !== 'boolean') errors.push('basedOnSources must be boolean');
  if (typeof expansion.extensionNote !== 'string') errors.push('extensionNote must be a string (use "" if none)');
  if (expansion.basedOnSources === false && !expansion.extensionNote.trim()) {
    errors.push('extensionNote required when basedOnSources is false');
  }
  if (errors.length) {
    throw new Error(`Expansion invalid: ${errors.join(', ')}`);
  }
  return expansion;
}

async function generateTopicExpansion({ nodeLabel, breadcrumb, sourcesText, baseUrl, apiKey, model }) {
  const { system, user } = buildTopicExpansionPrompt({ nodeLabel, breadcrumb, sourcesText });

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
      return validateExpansion(parsed);
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(`Topic expansion failed after retry: ${lastError.message}`);
}

module.exports = { generateTopicExpansion, validateExpansion };
