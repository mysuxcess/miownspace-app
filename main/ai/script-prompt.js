// main/ai/script-prompt.js
//
// The one thing that actually determines script quality here is this
// schema. Everything downstream (edge-tts per-slide, Remotion slide
// duration derived from narration length) depends on the model returning
// clean, parseable JSON — not prose we have to re-parse.

const SLIDE_SCHEMA_DESCRIPTION = `
Return ONLY a JSON array, no markdown fences, no commentary before or after.
Each element must match exactly:
{
  "slide": <number, 1-indexed>,
  "title": <short string, under 8 words>,
  "bullets": [<2-4 short strings, each under 12 words>],
  "narration": <string, the exact voiceover script for this slide,
                written to take roughly 15-25 seconds spoken aloud
                (about 40-70 words), plain conversational sentences,
                no stage directions, no slide numbers spoken aloud>
}
`.trim();

// Rough pacing: ~35 seconds of narration per slide once you include the
// pause/transition time Remotion adds between slides. Clamped so a very
// short or very long target doesn't produce a degenerate slide count.
function estimateSlideCount(targetLengthMinutes) {
  const raw = Math.round((targetLengthMinutes * 60) / 35);
  return Math.max(5, Math.min(40, raw));
}

function buildScriptPrompt({ topic, style, targetLengthMinutes, sourcesText, existingScript, rewriteInstructions }) {
  const slideCount = estimateSlideCount(targetLengthMinutes);

  const system = [
    'You are a scriptwriter for short educational explainer videos.',
    'You write ONLY from the provided source material — never invent facts,',
    'statistics, or claims that are not supported by the sources given.',
    'If the sources do not cover something relevant to the topic, leave it out',
    'rather than filling the gap with invented detail.',
    '',
    SLIDE_SCHEMA_DESCRIPTION,
  ].join('\n');

  const user = existingScript
    ? [
        `Topic: ${topic}`,
        `Style: ${style}`,
        `Target: approximately ${slideCount} slides for a ~${targetLengthMinutes} minute video.`,
        '',
        'EXISTING SCRIPT (as a JSON slide array) TO REWRITE:',
        '---',
        existingScript,
        '---',
        '',
        `REWRITE INSTRUCTIONS: ${rewriteInstructions || '(none given — tighten and improve it generally)'}`,
        '',
        'Source material (stay grounded in this):',
        '---',
        sourcesText,
        '---',
        '',
        'Produce the revised JSON array now, same schema.',
      ].join('\n')
    : [
        `Topic: ${topic}`,
        `Style: ${style}`,
        `Target: approximately ${slideCount} slides for a ~${targetLengthMinutes} minute video.`,
        '',
        'Source material (grounding — do not go beyond this):',
        '---',
        sourcesText,
        '---',
        '',
        'Produce the JSON array now.',
      ].join('\n');

  return { system, user, slideCount };
}

module.exports = { buildScriptPrompt, estimateSlideCount, SLIDE_SCHEMA_DESCRIPTION };
