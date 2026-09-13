// main/ipc-handlers.js
//
// Backs the nbAPI surface exposed in preload/nb-preload.js. Each handler
// is a stub with a clear TODO — wire real logic in as each feature area
// gets built (source fetching, AI generation, publish flow).

const { ipcMain, net, app } = require('electron');
const path = require('path');
const { generateVideoScript, validateScript } = require('./ai/script-generator');
const { estimateSlideCount } = require('./ai/script-prompt');
const { generateNarrationForScript, synthesizePodcastAudio } = require('./audio/narration-generator');
const { renderVideo } = require('./video/render-video');
const { listVoices } = require('./audio/tts-providers');
const { buildMindMapPrompt } = require('./ai/mindmap-prompt');
const { generateMindMap, validateMindMapNode } = require('./ai/mindmap-generator');
const { buildTopicExpansionPrompt } = require('./ai/topic-expansion-prompt');
const { generateTopicExpansion, validateExpansion } = require('./ai/topic-expansion-generator');
const { buildPodcastScriptPrompt } = require('./ai/podcast-script-prompt');
const { generatePodcastScript, validatePodcastScript } = require('./ai/podcast-script-generator');
const { extractJson } = require('./ai/json-utils');

function registerIpcHandlers(mainWindow) {
  // Helper for generation handlers to stream progress to the renderer.
  // Defined early so every handler below can call it directly.
  function sendProgress(sender, payload) {
    if (sender && !sender.isDestroyed()) sender.send('nb:progress', payload);
  }

  ipcMain.handle('nb:list-voices', async (_event, { provider }) => listVoices(provider));

  // --- Sources: fetch a URL from the MAIN process, not the renderer -----
  // Fetching here means the request isn't subject to the page's CORS
  // policy, which is why URL sources can't just be fetch()'d from the
  // notebook UI directly.
  ipcMain.handle('nb:fetch-source', async (_event, { url }) => {
    return new Promise((resolve, reject) => {
      const request = net.request(url);
      let body = '';

      request.on('response', (response) => {
        response.on('data', (chunk) => {
          body += chunk.toString();
        });
        response.on('end', () => {
          resolve({
            url,
            // TODO: real HTML -> readable text extraction (strip tags,
            // pull <title>, drop nav/script/style). Placeholder passes
            // raw body through for now.
            title: url,
            text: body,
          });
        });
      });

      request.on('error', (err) => reject(err));
      request.end();
    });
  });

  // --- Generation: routes to Puter.js / OpenAI-compatible / Remotion ----
  ipcMain.handle('nb:generate', async (event, { kind, options }) => {
    if (kind === 'video-script') {
      // Only the OpenAI-compatible path runs here. Puter.js is browser-only
      // (window.puter) and must be called from the renderer — see
      // nb:submit-script below for how that result comes back in.
      if (options.provider !== 'openai-compatible') {
        throw new Error(
          `Provider '${options.provider}' must generate the script client-side ` +
          `and hand it to main via nbAPI.submitScript(), not nbAPI.generate('video-script')`
        );
      }

      const { topic, style, targetLengthMinutes, sourcesText, existingScript, rewriteInstructions, baseUrl, apiKey, model } = options;

      if (!baseUrl || !apiKey || !model) {
        throw new Error('openai-compatible provider requires baseUrl, apiKey, and model');
      }

      return generateVideoScript({
        topic,
        style,
        targetLengthMinutes,
        sourcesText,
        existingScript,
        rewriteInstructions,
        baseUrl,
        apiKey,
        model,
      });
    }

    // --- Podcast script: continuous text, same rewrite-capable pattern ----
    if (kind === 'podcast-script') {
      if (options.provider !== 'openai-compatible') {
        throw new Error(
          `Provider '${options.provider}' must generate the script client-side ` +
          `and hand it to main via nbAPI.submitPodcastScript(), not nbAPI.generate('podcast-script')`
        );
      }
      const { topic, targetLengthMinutes, sourcesText, tone, existingScript, rewriteInstructions, baseUrl, apiKey, model } = options;
      if (!baseUrl || !apiKey || !model) {
        throw new Error('openai-compatible provider requires baseUrl, apiKey, and model');
      }
      return generatePodcastScript({
        topic, targetLengthMinutes, sourcesText, tone, existingScript, rewriteInstructions, baseUrl, apiKey, model,
      });
    }

    // --- Narration: per-slide TTS synthesis, sequential (CPU-bound host) --
    if (kind === 'narration') {
      const { script, provider, voice, outputDir } = options;

      if (!Array.isArray(script) || script.length === 0) {
        throw new Error('narration requires a validated script array');
      }

      const resolvedOutputDir = outputDir || path.join(app.getPath('temp'), 'miownspace-narration');

      return generateNarrationForScript({
        script,
        provider,
        voice,
        outputDir: resolvedOutputDir,
        onProgress: (payload) => sendProgress(event.sender, { stage: 'narration', ...payload }),
      });
    }

    // --- Podcast narration: ONE continuous file, a real finished artifact -
    if (kind === 'podcast-narration') {
      const { text, provider, voice, outputDir, fileName } = options;
      if (!text || typeof text !== 'string') {
        throw new Error('podcast-narration requires a non-empty text string');
      }
      const resolvedOutputDir = outputDir || path.join(app.getPath('temp'), 'miownspace-podcasts');
      return synthesizePodcastAudio({ text, provider, voice, outputDir: resolvedOutputDir, fileName });
    }

    // --- Video render: narrated slides -> one MP4 via Remotion ------------
    if (kind === 'video-render') {
      const { slides, resolution, fps, outputDir } = options;
      if (!Array.isArray(slides) || slides.length === 0) {
        throw new Error('video-render requires narrated slides (run narration first)');
      }
      const resolvedOutputDir = outputDir || path.join(app.getPath('temp'), 'miownspace-videos');
      return renderVideo({
        slides,
        resolution: resolution || '720p',
        fps: fps || 24,
        outputDir: resolvedOutputDir,
        onProgress: (payload) => sendProgress(event.sender, { stage: 'video-render', ...payload }),
      });
    }

    // --- Mind map: nested-JSON theme tree grounded in sources -------------
    if (kind === 'mind-map') {
      if (options.provider !== 'openai-compatible') {
        throw new Error(
          `Provider '${options.provider}' must generate the mind map client-side ` +
          `and hand it to main via nbAPI.submitMindMap(), not nbAPI.generate('mind-map')`
        );
      }
      const { topic, sourcesText, baseUrl, apiKey, model } = options;
      if (!baseUrl || !apiKey || !model) {
        throw new Error('openai-compatible provider requires baseUrl, apiKey, and model');
      }
      return generateMindMap({ topic, sourcesText, baseUrl, apiKey, model });
    }

    // --- Topic expansion: full explanation for a clicked mind-map node ---
    if (kind === 'topic-expansion') {
      if (options.provider !== 'openai-compatible') {
        throw new Error(
          `Provider '${options.provider}' must generate the expansion client-side ` +
          `and hand it to main via nbAPI.submitTopicExpansion(), not nbAPI.generate('topic-expansion')`
        );
      }
      const { nodeLabel, breadcrumb, sourcesText, baseUrl, apiKey, model } = options;
      if (!baseUrl || !apiKey || !model) {
        throw new Error('openai-compatible provider requires baseUrl, apiKey, and model');
      }
      return generateTopicExpansion({ nodeLabel, breadcrumb, sourcesText, baseUrl, apiKey, model });
    }

    // TODO: dispatch remaining kinds:
    //   'report' | 'study-guide' | 'flashcards' | 'quiz' | 'faq' | 'data-table'
    //     -> text generation via AI layer
    //   'slide-deck' -> lighter media pipeline
    //   'video' -> takes narrated slides (from 'narration' above) and runs
    //              Remotion + ffmpeg, emitting progress via sendProgress()
    throw new Error(`generate('${kind}') not implemented yet`);
  });

  // --- Prompt building: shared by both providers so the schema/prompt --
  // never drifts between the openai-compatible path (built in main) and
  // the Puter path (built here, sent to the renderer, run against
  // window.puter.ai.chat there).
  ipcMain.handle('nb:build-script-prompt', async (_event, options) => {
    const { buildScriptPrompt } = require('./ai/script-prompt');
    return buildScriptPrompt(options);
  });

  ipcMain.handle('nb:build-mindmap-prompt', async (_event, options) => buildMindMapPrompt(options));

  ipcMain.handle('nb:build-topic-expansion-prompt', async (_event, options) =>
    buildTopicExpansionPrompt(options)
  );

  ipcMain.handle('nb:build-podcast-script-prompt', async (_event, options) => buildPodcastScriptPrompt(options));

  // --- Script submission: the Puter-path counterpart to nb:generate -----
  // The renderer calls window.puter.ai.chat() itself (it has to — Puter
  // only works in a browser context), then hands the raw text here so
  // main applies the SAME validation the openai-compatible path gets.
  // This is the only place a Puter-generated script becomes "trusted"
  // enough to feed into the video render pipeline.
  ipcMain.handle('nb:submit-script', async (_event, { rawText, targetLengthMinutes }) => {
    const { extractJsonArray } = require('./ai/script-generator');
    const expectedSlideCount = estimateSlideCount(targetLengthMinutes);
    const parsed = extractJsonArray(rawText);
    return validateScript(parsed, expectedSlideCount);
  });

  // --- Mind map / topic expansion submission: same Puter-path pattern ---
  ipcMain.handle('nb:submit-mindmap', async (_event, { rawText }) => {
    const parsed = extractJson(rawText, 'object');
    validateMindMapNode(parsed);
    const { countNodes } = require('./ai/mindmap-generator');
    return { tree: parsed, nodeCount: countNodes(parsed) };
  });

  ipcMain.handle('nb:submit-topic-expansion', async (_event, { rawText }) => {
    const parsed = extractJson(rawText, 'object');
    return validateExpansion(parsed);
  });

  ipcMain.handle('nb:submit-podcast-script', async (_event, { rawText }) => {
    const parsed = extractJson(rawText, 'object');
    return validatePodcastScript(parsed);
  });

  // --- Publish: opens the target platform + reveals the local file ------
  ipcMain.handle('nb:publish', async (_event, { target, filePath }) => {
    // TODO: shell.openPath(filePath) + shell.openExternal(platformUrl)
    throw new Error(`publish to '${target}' not implemented yet`);
  });

  return { sendProgress };
}

module.exports = { registerIpcHandlers };
