// main/video/render-video.js
//
// VERIFY AGAINST YOUR INSTALLED REMOTION VERSION before relying on this.
// The @remotion/bundler / @remotion/renderer programmatic API (bundle(),
// selectComposition(), renderMedia() with an onProgress callback) is
// current as of Remotion v4, but this hasn't been run in this sandbox —
// no headless-Chromium-capable environment here, and Remotion downloads
// its own Chromium binary on first render if one isn't already cached.
// First real run will be slow (Chromium download) even before the
// documented 20-25 min (1080p/30fps) / 8-10 min (720p/24fps) render time
// on this CPU-only host.
//
// This module deliberately does NOT touch narration or scripting — it
// only takes already-narrated slides (from narration-generator.js, which
// already measured real per-clip duration via ffprobe) and turns them
// into one MP4. If narration hasn't run, there's nothing valid to render.

const path = require('path');
const fs = require('fs');

const RESOLUTIONS = {
  '1080p': { width: 1920, height: 1080 },
  '720p': { width: 1280, height: 720 },
};

async function renderVideo({ slides, resolution = '720p', fps = 24, outputDir, onProgress }) {
  if (!Array.isArray(slides) || slides.length === 0) {
    throw new Error('renderVideo requires narrated slides (with narrationAudioPath + durationSeconds)');
  }

  const missingAudio = slides.find((s) => !s.narrationAudioPath);
  if (missingAudio) {
    throw new Error(
      `Slide ${missingAudio.slide} has no narrationAudioPath — run narration before rendering`
    );
  }

  const { width, height } = RESOLUTIONS[resolution] || RESOLUTIONS['720p'];

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // Required lazily so a missing `npm install` of these (large, optional-
  // feeling) packages doesn't break every other feature in the app —
  // only video rendering specifically fails until they're installed.
  let bundle, selectComposition, renderMedia;
  try {
    ({ bundle } = require('@remotion/bundler'));
    ({ selectComposition, renderMedia } = require('@remotion/renderer'));
  } catch (err) {
    throw new Error(
      "Remotion isn't installed — run `npm install` in the project root " +
      `(needs @remotion/bundler, @remotion/renderer, remotion, react, react-dom). Original error: ${err.message}`
    );
  }

  const entryPoint = path.join(__dirname, 'remotion', 'src', 'index.ts');
  const bundleLocation = await bundle({ entryPoint });

  const inputProps = { slides };

  const composition = await selectComposition({
    serveUrl: bundleLocation,
    id: 'MibookVideo',
    inputProps,
  });

  const outPath = path.join(outputDir, `video-${Date.now()}.mp4`);
  const totalFrames = composition.durationInFrames;

  await renderMedia({
    composition: { ...composition, fps, width, height },
    serveUrl: bundleLocation,
    codec: 'h264',
    outputLocation: outPath,
    inputProps,
    onProgress: ({ renderedFrames }) => {
      if (onProgress) {
        const percent = totalFrames ? Math.round((renderedFrames / totalFrames) * 100) : 0;
        onProgress({ renderedFrames, totalFrames, percent });
      }
    },
  });

  // Total duration is exactly what the composition was computed to be —
  // no need to re-measure with ffprobe like narration does, since Remotion
  // controls this precisely via calculateMetadata (see Root.tsx).
  const durationSeconds = totalFrames / fps;

  return { filePath: outPath, durationSeconds, totalFrames, width, height, fps };
}

module.exports = { renderVideo, RESOLUTIONS };
