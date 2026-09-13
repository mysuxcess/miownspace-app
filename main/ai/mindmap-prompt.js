// main/ai/mindmap-prompt.js

const MAX_DEPTH = 3;
const MIN_CHILDREN = 2;
const MAX_CHILDREN = 6;

const SCHEMA_DESCRIPTION = `
Return ONLY a JSON object, no markdown fences, no commentary before or after.
It must match exactly:
{
  "label": <string, the central topic, under 6 words>,
  "children": [
    {
      "label": <string, a major theme from the sources, under 8 words>,
      "children": [
        {
          "label": <string, a sub-point under that theme, under 10 words>,
          "children": []
        }
      ]
    }
  ]
}
Nest up to ${MAX_DEPTH} levels deep (root counts as level 1). Each node with
children should have between ${MIN_CHILDREN} and ${MAX_CHILDREN} children.
Leaf nodes have an empty children array. Every label must correspond to
something actually present in the source material — do not invent themes,
categories, or terminology the sources don't support.
`.trim();

function buildMindMapPrompt({ topic, sourcesText }) {
  const system = [
    'You build mind maps that map the actual structure of a set of source',
    'documents — the themes, entities, and relationships that are really',
    'there, not a generic outline of the topic in general.',
    '',
    SCHEMA_DESCRIPTION,
  ].join('\n');

  const user = [
    `Central topic: ${topic}`,
    '',
    'Source material (the mind map must reflect ONLY what is here):',
    '---',
    sourcesText,
    '---',
    '',
    'Produce the JSON object now.',
  ].join('\n');

  return { system, user };
}

module.exports = { buildMindMapPrompt, MAX_DEPTH, MIN_CHILDREN, MAX_CHILDREN };
