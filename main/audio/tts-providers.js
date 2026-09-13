// main/audio/tts-providers.js
//
// Two providers, both invoked as child processes from main — unlike the
// script-generation split, narration doesn't have a "must run in the
// renderer" constraint, so both live here.
//
// IMPORTANT — verify before shipping:
// - edge-tts voice IDs below are standard Microsoft neural voice names
//   and should be stable, but confirm with `edge-tts --list-voices`.
// - Kokoro voice IDs are Kokoro's naming convention (language+gender
//   prefix, e.g. af_ = American female). VERIFY these against whatever
//   Kokoro release/checkpoint you actually install — voice sets have
//   changed across versions and this list is not guaranteed current.

const PROVIDERS = {
  'edge-tts': {
    label: 'edge-tts (fast, cloud)',
    voices: [
      { id: 'en-US-JennyNeural', label: 'Jenny (US, warm)' },
      { id: 'en-US-GuyNeural', label: 'Guy (US, confident)' },
      { id: 'en-GB-RyanNeural', label: 'Ryan (UK, measured)' },
      { id: 'en-GB-SoniaNeural', label: 'Sonia (UK, clear)' },
      { id: 'en-AU-NatashaNeural', label: 'Natasha (AU, friendly)' },
      { id: 'en-US-AriaNeural', label: 'Aria (US, narrative)' },
    ],
  },
  kokoro: {
    label: 'Kokoro-82M (local, natural)',
    voices: [
      { id: 'af_heart', label: 'Heart (American female)' },
      { id: 'af_bella', label: 'Bella (American female)' },
      { id: 'am_michael', label: 'Michael (American male)' },
      { id: 'am_fenrir', label: 'Fenrir (American male)' },
      { id: 'bf_emma', label: 'Emma (British female)' },
      { id: 'bm_george', label: 'George (British male)' },
    ],
  },
};

function listVoices(provider) {
  const config = PROVIDERS[provider];
  if (!config) throw new Error(`Unknown TTS provider '${provider}'`);
  return config.voices;
}

function isValidVoice(provider, voiceId) {
  return listVoices(provider).some((v) => v.id === voiceId);
}

module.exports = { PROVIDERS, listVoices, isValidVoice };
