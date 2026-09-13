// main/audio/narration-generator.js
//
// Takes a validated script (the { script: [...slides] } shape produced by
// script-generator.js / the Puter path) and synthesizes one audio file per
// slide, measuring each one's real duration so the video step can size
// slides to their narration instead of guessing.
//
// Runs slides SEQUENTIALLY, not in parallel. This host is CPU-bound
// (i3/4-core/no-GPU) and Kokoro inference competes for the same cores
// Remotion will need later — parallelizing narration would just make the
// eventual render slower for no real time savings on a 4-core box.

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { isValidVoice } = require('./tts-providers');

function runCommand(command, args, { env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, ...env } });
    let stderr = '';

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (err) => {
      // ENOENT here almost always means the binary isn't installed —
      // surface that plainly instead of a raw spawn error.
      if (err.code === 'ENOENT') {
        reject(new Error(`'${command}' not found on PATH — is it installed?`));
      } else {
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`${command} exited ${code}: ${stderr.slice(0, 500)}`));
      } else {
        resolve();
      }
    });
  });
}

async function synthesizeEdgeTts({ text, voice, outPath }) {
  // edge-tts CLI: pip install edge-tts
  await runCommand('edge-tts', ['--voice', voice, '--text', text, '--write-media', outPath]);
}

async function synthesizeKokoro({ text, voice, outPath }) {
  const scriptPath = path.join(__dirname, 'kokoro_synth.py');
  await runCommand('python3', [scriptPath, '--text', text, '--voice', voice, '--out', outPath]);
}

async function getAudioDurationSeconds(filePath) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'json',
      filePath,
    ]);

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

    child.on('error', (err) => {
      if (err.code === 'ENOENT') {
        reject(new Error("'ffprobe' not found on PATH — ffmpeg (which bundles it) must be installed"));
      } else {
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`ffprobe exited ${code}: ${stderr.slice(0, 300)}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        resolve(parseFloat(parsed.format.duration));
      } catch (err) {
        reject(new Error(`Could not parse ffprobe output: ${err.message}`));
      }
    });
  });
}

/**
 * Synthesizes narration for every slide in a validated script.
 *
 * @param {object} opts
 * @param {Array}  opts.script     - validated slides (from script-generator)
 * @param {string} opts.provider   - 'edge-tts' | 'kokoro'
 * @param {string} opts.voice      - voice id, must be valid for provider
 * @param {string} opts.outputDir  - directory to write per-slide audio into
 * @param {function} [opts.onProgress] - called with { slide, total, status }
 * @returns {Promise<{ slides: Array, totalDurationSeconds: number }>}
 *   slides = input script with narrationAudioPath + durationSeconds added
 */
async function generateNarrationForScript({ script, provider, voice, outputDir, onProgress }) {
  if (!isValidVoice(provider, voice)) {
    throw new Error(`Voice '${voice}' is not valid for provider '${provider}'`);
  }

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const synthesize = provider === 'edge-tts' ? synthesizeEdgeTts
    : provider === 'kokoro' ? synthesizeKokoro
    : null;

  if (!synthesize) {
    throw new Error(`Unknown narration provider '${provider}'`);
  }

  const results = [];
  let totalDurationSeconds = 0;

  for (let i = 0; i < script.length; i += 1) {
    const slide = script[i];
    const ext = provider === 'edge-tts' ? 'mp3' : 'wav';
    const outPath = path.join(outputDir, `slide-${String(slide.slide).padStart(3, '0')}.${ext}`);

    if (onProgress) {
      onProgress({ slide: slide.slide, total: script.length, status: 'synthesizing' });
    }

    await synthesize({ text: slide.narration, voice, outPath });
    const durationSeconds = await getAudioDurationSeconds(outPath);

    totalDurationSeconds += durationSeconds;
    results.push({ ...slide, narrationAudioPath: outPath, durationSeconds });

    if (onProgress) {
      onProgress({ slide: slide.slide, total: script.length, status: 'done', durationSeconds });
    }
  }

  return { slides: results, totalDurationSeconds };
}

/**
 * Synthesizes ONE continuous audio file — a podcast episode, not per-slide
 * clips. This is a real, complete, playable artifact the moment it
 * finishes, unlike video's per-slide clips which still need Remotion to
 * become a finished deliverable — that's why only this path is eligible
 * to be logged into the media library (see db.js `media` store).
 *
 * @param {object} opts
 * @param {string} opts.text       - full episode script, continuous text
 * @param {string} opts.provider   - 'edge-tts' | 'kokoro'
 * @param {string} opts.voice      - voice id, must be valid for provider
 * @param {string} opts.outputDir  - directory to write the episode file into
 * @param {string} [opts.fileName] - base name (without extension); default 'episode'
 * @returns {Promise<{ filePath: string, durationSeconds: number }>}
 */
async function synthesizePodcastAudio({ text, provider, voice, outputDir, fileName = 'episode' }) {
  if (!isValidVoice(provider, voice)) {
    throw new Error(`Voice '${voice}' is not valid for provider '${provider}'`);
  }

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const synthesize = provider === 'edge-tts' ? synthesizeEdgeTts
    : provider === 'kokoro' ? synthesizeKokoro
    : null;

  if (!synthesize) {
    throw new Error(`Unknown narration provider '${provider}'`);
  }

  const ext = provider === 'edge-tts' ? 'mp3' : 'wav';
  const outPath = path.join(outputDir, `${fileName}-${Date.now()}.${ext}`);

  await synthesize({ text, voice, outPath });
  const durationSeconds = await getAudioDurationSeconds(outPath);

  return { filePath: outPath, durationSeconds };
}

module.exports = { generateNarrationForScript, synthesizePodcastAudio, getAudioDurationSeconds };
