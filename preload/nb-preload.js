// preload/nb-preload.js
//
// The only surface the notebook renderer gets into the main process.
// contextIsolation is on and nodeIntegration is off in main.js, so this
// is the sole bridge — nothing else reaches Node or Electron internals.

const { contextBridge, ipcRenderer } = require('electron');

// Channel names centralized here so main/ipc-handlers.js and this file
// can't drift out of sync silently.
const CHANNELS = {
  FETCH_SOURCE: 'nb:fetch-source',
  GENERATE: 'nb:generate',
  BUILD_SCRIPT_PROMPT: 'nb:build-script-prompt',
  SUBMIT_SCRIPT: 'nb:submit-script',
  BUILD_MINDMAP_PROMPT: 'nb:build-mindmap-prompt',
  SUBMIT_MINDMAP: 'nb:submit-mindmap',
  BUILD_TOPIC_EXPANSION_PROMPT: 'nb:build-topic-expansion-prompt',
  SUBMIT_TOPIC_EXPANSION: 'nb:submit-topic-expansion',
  BUILD_PODCAST_SCRIPT_PROMPT: 'nb:build-podcast-script-prompt',
  SUBMIT_PODCAST_SCRIPT: 'nb:submit-podcast-script',
  PUBLISH: 'nb:publish',
  PROGRESS_EVENT: 'nb:progress', // main -> renderer, one-way
};

contextBridge.exposeInMainWorld('nbAPI', {
  /**
   * Returns the voice list for a TTS provider: 'edge-tts' | 'kokoro'.
   */
  listVoices: (provider) => ipcRenderer.invoke('nb:list-voices', { provider }),

  /**
   * Fetch a URL source through the main process, sidestepping renderer
   * CORS restrictions. Returns { url, title, text } or throws.
   */
  fetchSource: (url) => ipcRenderer.invoke(CHANNELS.FETCH_SOURCE, { url }),

  /**
   * Generate a Studio artifact (report, quiz, video, etc).
   * kind: 'report' | 'study-guide' | 'flashcards' | 'quiz' | 'mind-map'
   *     | 'faq' | 'data-table' | 'audio' | 'slide-deck' | 'video'
   * options: kind-specific payload (for video: topic, style, voice,
   *          targetLength, resolution, fps)
   */
  generate: (kind, options) =>
    ipcRenderer.invoke(CHANNELS.GENERATE, { kind, options }),

  /**
   * Returns { system, user, slideCount } — the same prompt the
   * openai-compatible path uses internally. Call this before running
   * window.puter.ai.chat() so both providers stay on one prompt schema.
   */
  buildScriptPrompt: (options) =>
    ipcRenderer.invoke(CHANNELS.BUILD_SCRIPT_PROMPT, options),

  /**
   * Puter-path counterpart to generate('video-script'). Puter.js only
   * runs in the browser, so the renderer must call window.puter.ai.chat()
   * itself, then pass the raw text here for validation before it's
   * trusted as input to the video render pipeline.
   */
  submitScript: (rawText, targetLengthMinutes) =>
    ipcRenderer.invoke(CHANNELS.SUBMIT_SCRIPT, { rawText, targetLengthMinutes }),

  /**
   * Same shared-prompt pattern as buildScriptPrompt, for the mind map.
   * Returns { system, user }.
   */
  buildMindMapPrompt: (options) =>
    ipcRenderer.invoke(CHANNELS.BUILD_MINDMAP_PROMPT, options),

  /**
   * Puter-path counterpart to generate('mind-map').
   */
  submitMindMap: (rawText) =>
    ipcRenderer.invoke(CHANNELS.SUBMIT_MINDMAP, { rawText }),

  /**
   * Prompt for expanding one clicked mind-map node into full explanatory
   * content. Returns { system, user }.
   */
  buildTopicExpansionPrompt: (options) =>
    ipcRenderer.invoke(CHANNELS.BUILD_TOPIC_EXPANSION_PROMPT, options),

  /**
   * Puter-path counterpart to generate('topic-expansion'). The result has
   * a `basedOnSources` flag — surface that to the user before letting
   * them add it to Sources, don't silently treat it as equally trusted.
   */
  submitTopicExpansion: (rawText) =>
    ipcRenderer.invoke(CHANNELS.SUBMIT_TOPIC_EXPANSION, { rawText }),

  /**
   * Prompt for a continuous podcast script (or a rewrite of one you paste
   * in). Returns { system, user }.
   */
  buildPodcastScriptPrompt: (options) =>
    ipcRenderer.invoke(CHANNELS.BUILD_PODCAST_SCRIPT_PROMPT, options),

  /**
   * Puter-path counterpart to generate('podcast-script').
   */
  submitPodcastScript: (rawText) =>
    ipcRenderer.invoke(CHANNELS.SUBMIT_PODCAST_SCRIPT, { rawText }),

  /**
   * Hand off a rendered artifact to a publish target.
   * target: 'youtube' | 'vimeo' | 'dailymotion' | 'local'
   */
  publish: (target, filePath) =>
    ipcRenderer.invoke(CHANNELS.PUBLISH, { target, filePath }),

  /**
   * Subscribe to progress events for long-running generation (video render,
   * TTS pass, etc). Returns an unsubscribe function.
   */
  onProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on(CHANNELS.PROGRESS_EVENT, handler);
    return () => ipcRenderer.removeListener(CHANNELS.PROGRESS_EVENT, handler);
  },
});
