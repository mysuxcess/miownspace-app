// main/ai/podcast-script-prompt.js
//
// Unlike the video script (per-slide JSON, one narration chunk per slide),
// a podcast script is one continuous piece — there's no slide to sync
// against, just an episode. Schema stays deliberately simple: title + one
// script string.

const SCHEMA_DESCRIPTION = `
Return ONLY a JSON object, no markdown fences, no commentary before or after.
It must match exactly:
{
  "title": <string, episode title>,
  "script": <string, the full continuous spoken script for the episode,
             written as natural spoken-word prose a host would read aloud,
             no slide markers, no stage directions>
}
`.trim();

function estimateWordCount(targetLengthMinutes) {
  // ~150 spoken words per minute is a reasonable average pace.
  return Math.round(targetLengthMinutes * 150);
}

function buildPodcastScriptPrompt({ topic, targetLengthMinutes, sourcesText, tone, existingScript, rewriteInstructions }) {
  const targetWords = estimateWordCount(targetLengthMinutes);
  const toneLine = `Tone: ${tone || 'neutral, clear, informative'}.`;

  const system = [
    'You are a podcast scriptwriter. You write ONLY from the provided',
    'source material — never invent facts, statistics, or claims that are',
    'not supported by the sources given.',
    '',
    SCHEMA_DESCRIPTION,
  ].join('\n');

  const user = existingScript
    ? [
        `Topic: ${topic}`,
        `Target length: approximately ${targetLengthMinutes} minutes (~${targetWords} words).`,
        toneLine,
        '',
        'EXISTING SCRIPT TO REWRITE:',
        '---',
        existingScript,
        '---',
        '',
        `REWRITE INSTRUCTIONS: ${rewriteInstructions || '(none given beyond the tone above — tighten and improve it generally)'}`,
        '',
        'Source material (stay grounded in this):',
        '---',
        sourcesText,
        '---',
        '',
        'Produce the revised JSON object now.',
      ].join('\n')
    : [
        `Topic: ${topic}`,
        `Target length: approximately ${targetLengthMinutes} minutes (~${targetWords} words).`,
        toneLine,
        '',
        'Source material (the script must reflect ONLY what is here):',
        '---',
        sourcesText,
        '---',
        '',
        'Produce the JSON object now.',
      ].join('\n');

  return { system, user };
}

module.exports = { buildPodcastScriptPrompt, estimateWordCount };
