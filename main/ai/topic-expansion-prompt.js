// main/ai/topic-expansion-prompt.js
//
// This output is meant to be addable back into Sources, which means it
// will later ground chat answers just like anything the user uploaded.
// That's a real risk: if the model quietly fills gaps with invented
// detail and it gets treated as a trusted source, hallucination becomes
// indistinguishable from the user's actual material. The schema below
// forces the model to separate "this came from your sources" from "this
// is general knowledge I added" so the user can see the difference
// before deciding to add it.

const SCHEMA_DESCRIPTION = `
Return ONLY a JSON object, no markdown fences, no commentary before or after.
It must match exactly:
{
  "title": <string, a clear title for this topic>,
  "body": <string, several paragraphs explaining this topic in full,
           written as standalone reference material>,
  "basedOnSources": <boolean, true only if the body is drawn entirely
                      from the provided source material>,
  "extensionNote": <string, empty ("") if basedOnSources is true;
                     otherwise a short, specific note on which parts of
                     the body go beyond what the sources actually say>
}
Prefer drawing entirely from the sources. Only extend beyond them if the
sources don't cover the topic in enough depth to be useful on their own —
and if you do, extensionNote must say specifically what you added versus
what came from the sources. Do not silently blend the two.
`.trim();

function buildTopicExpansionPrompt({ nodeLabel, breadcrumb, sourcesText }) {
  const system = [
    'You write reference material expanding on one node of a mind map',
    'that was built from a set of source documents.',
    '',
    SCHEMA_DESCRIPTION,
  ].join('\n');

  const user = [
    `Topic to expand: ${nodeLabel}`,
    breadcrumb ? `Context (path from root topic): ${breadcrumb}` : '',
    '',
    'Source material (draw from this first):',
    '---',
    sourcesText,
    '---',
    '',
    'Produce the JSON object now.',
  ].filter(Boolean).join('\n');

  return { system, user };
}

module.exports = { buildTopicExpansionPrompt };
