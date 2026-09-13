#!/usr/bin/env python3
"""
kokoro_synth.py — synthesize a single narration line with Kokoro-82M.

Requires: pip install kokoro-onnx soundfile
Also requires the Kokoro model + voices files downloaded per Kokoro's own
setup instructions (kokoro-v1.0.onnx + voices-v1.0.bin as of this writing —
VERIFY current filenames against Kokoro's release page, these have moved
before). Point KOKORO_MODEL_PATH / KOKORO_VOICES_PATH env vars at them,
or edit the defaults below.

Usage:
  python3 kokoro_synth.py --text "..." --voice af_heart --out slide_01.wav
"""

import argparse
import os
import sys

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--text', required=True)
    parser.add_argument('--voice', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--speed', type=float, default=1.0)
    args = parser.parse_args()

    try:
        from kokoro_onnx import Kokoro
        import soundfile as sf
    except ImportError:
        print(
            "ERROR: kokoro-onnx not installed. Run: pip install kokoro-onnx soundfile",
            file=sys.stderr,
        )
        sys.exit(1)

    model_path = os.environ.get('KOKORO_MODEL_PATH', 'kokoro-v1.0.onnx')
    voices_path = os.environ.get('KOKORO_VOICES_PATH', 'voices-v1.0.bin')

    if not os.path.exists(model_path) or not os.path.exists(voices_path):
        print(
            f"ERROR: Kokoro model files not found at '{model_path}' / '{voices_path}'. "
            "Download them per Kokoro's setup docs and set KOKORO_MODEL_PATH / "
            "KOKORO_VOICES_PATH, or place them next to this script.",
            file=sys.stderr,
        )
        sys.exit(1)

    kokoro = Kokoro(model_path, voices_path)
    samples, sample_rate = kokoro.create(args.text, voice=args.voice, speed=args.speed)
    sf.write(args.out, samples, sample_rate)


if __name__ == '__main__':
    main()
