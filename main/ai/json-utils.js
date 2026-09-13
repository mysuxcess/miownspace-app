// main/ai/json-utils.js
//
// Models wrap JSON in ```json fences or add a stray sentence despite
// instructions not to. Strip fences, try a direct parse, then fall back
// to grabbing the first bracketed block of the requested shape.

function extractJson(rawText, shape = 'object') {
  const stripped = rawText.replace(/```json|```/g, '').trim();

  try {
    return JSON.parse(stripped);
  } catch (_err) {
    const [open, close] = shape === 'array' ? ['[', ']'] : ['{', '}'];
    const start = stripped.indexOf(open);
    const end = stripped.lastIndexOf(close);
    if (start === -1 || end === -1 || end <= start) {
      throw new Error(`No JSON ${shape} found in model output`);
    }
    return JSON.parse(stripped.slice(start, end + 1));
  }
}

module.exports = { extractJson };
