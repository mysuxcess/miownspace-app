// main/ai/script-generator.js
//
// IMPORTANT: this module only handles the OpenAI-compatible fallback path.
// Puter.js is a browser-only SDK (window.puter) — it authenticates via the
// user's browser session and cannot be called from the Electron main
// process. When the notebook is set to "Puter" in Settings, the renderer
// calls window.puter.ai.chat(...) directly using the SAME prompt built by
// script-prompt.js, then hands the result to main via nb:submit-script
// (see ipc-handlers.js) — main only ever validates it, never generates it.

const { buildScriptPrompt } = require('./script-prompt');
const { callOpenAICompatible } = require('./openai-compatible-client');
const { extractJson } = require('./json-utils');

function extractJsonArray(rawText) {
  return extractJson(rawText, 'array');
}

function validateScript(script, expectedSlideCount) {
  if (!Array.isArray(script) || script.length === 0) {
    throw new Error('Script must be a non-empty array');
  }

  script.forEach((slide, i) => {
    const errors = [];
    if (typeof slide.slide !== 'number') errors.push('slide (number) missing');
    if (typeof slide.title !== 'string' || !slide.title.trim()) errors.push('title missing');
    if (!Array.isArray(slide.bullets) || slide.bullets.length < 1) errors.push('bullets missing/empty');
    if (typeof slide.narration !== 'string' || slide.narration.trim().length < 10) {
      errors.push('narration missing or too short');
    }
    if (errors.length) {
      throw new Error(`Slide ${i + 1} invalid: ${errors.join(', ')}`);
    }
  });

  // Not a hard failure — models drift on count sometimes — but worth
  // surfacing so the caller can decide whether to accept or regenerate.
  const countDelta = Math.abs(script.length - expectedSlideCount);
  const withinTolerance = countDelta <= Math.max(2, Math.round(expectedSlideCount * 0.25));

  return { script, slideCountMatched: withinTolerance, actualSlideCount: script.length };
}

/**
 * Generates a grounded video script via the OpenAI-compatible fallback.
 * Retries once with an explicit "fix the JSON" instruction if the first
 * response doesn't parse or validate — cheaper than failing the whole
 * video generation over a formatting slip.
 */
async function generateVideoScript({
  topic,
  style,
  targetLengthMinutes,
  sourcesText,
  existingScript,
  rewriteInstructions,
  baseUrl,
  apiKey,
  model,
}) {
  const { system, user, slideCount } = buildScriptPrompt({
    topic,
    style,
    targetLengthMinutes,
    sourcesText,
    existingScript,
    rewriteInstructions,
  });

  let lastError = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const userPrompt =
      attempt === 0
        ? user
        : `${user}\n\nYour previous response was not valid JSON matching the schema. ` +
          `Return ONLY the corrected JSON array, nothing else.`;

    try {
      const raw = await callOpenAICompatible({ baseUrl, apiKey, model, system, user: userPrompt });
      const parsed = extractJsonArray(raw);
      return validateScript(parsed, slideCount);
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(`Script generation failed after retry: ${lastError.message}`);
}

module.exports = { generateVideoScript, validateScript, extractJsonArray };
