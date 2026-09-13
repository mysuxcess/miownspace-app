// main/ai/mindmap-generator.js
//
// Same split as script-generator.js: this only handles the
// OpenAI-compatible path. Puter runs in the renderer against
// window.puter.ai.chat() using buildMindMapPrompt(), then hands the raw
// text to nb:submit-mindmap for the same validation below.

const { buildMindMapPrompt, MAX_DEPTH } = require('./mindmap-prompt');
const { callOpenAICompatible } = require('./openai-compatible-client');
const { extractJson } = require('./json-utils');

function validateMindMapNode(node, depth = 1, path = 'root') {
  if (typeof node !== 'object' || node === null) {
    throw new Error(`${path}: not an object`);
  }
  if (typeof node.label !== 'string' || !node.label.trim()) {
    throw new Error(`${path}: label missing`);
  }
  if (!Array.isArray(node.children)) {
    throw new Error(`${path}: children must be an array (use [] for leaves)`);
  }
  if (depth > MAX_DEPTH && node.children.length > 0) {
    throw new Error(`${path}: exceeds max depth (${MAX_DEPTH}) but still has children`);
  }
  node.children.forEach((child, i) => validateMindMapNode(child, depth + 1, `${path}.children[${i}]`));
  return true;
}

function countNodes(node) {
  return 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0);
}

async function generateMindMap({ topic, sourcesText, baseUrl, apiKey, model }) {
  const { system, user } = buildMindMapPrompt({ topic, sourcesText });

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
      validateMindMapNode(parsed);
      return { tree: parsed, nodeCount: countNodes(parsed) };
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(`Mind map generation failed after retry: ${lastError.message}`);
}

module.exports = { generateMindMap, validateMindMapNode, countNodes };
