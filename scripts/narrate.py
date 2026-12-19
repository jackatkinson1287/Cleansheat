"""Makes the demo voiceover with the open-source Kokoro text-to-speech model, run locally.

Setup (once): pip install kokoro-onnx soundfile, and download kokoro-v1.0.onnx and voices-v1.0.bin
from https://github.com/thewh1teagle/kokoro-onnx/releases (model-files-v1.0) into $KOKORO_DIR.
Run: python scripts/narrate.py [voice]  ->  <tmp>/cleansheet-vo/<id>.wav, click.wav and durations.json
scripts/record-demo.js reads durations.json to time each scene to its line.
"""
import json, os, sys, tempfile
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vo_lines import LINES

voice = sys.argv[1] if len(sys.argv) > 1 else 'am_fenrir'
model_dir = os.environ.get('KOKORO_DIR', '/tmp/tts')
out = os.path.join(tempfile.gettempdir(), 'cleansheet-vo')
os.makedirs(out, exist_ok=True)
k = Kokoro(os.path.join(model_dir, 'kokoro-v1.0.onnx'), os.path.join(model_dir, 'voices-v1.0.bin'))
lang = 'en-gb' if voice.startswith('b') else 'en-us'
durations = {}
for key, text in LINES:
    audio, sr = k.create(text, voice=voice, speed=1.0, lang=lang)
    sf.write(os.path.join(out, key + '.wav'), audio, sr)
    durations[key] = round(len(audio) / sr, 3)
    print(key, durations[key])

# A soft mouse click: a short, decaying burst of filtered noise with a little low thump.
sr = 48000
n = int(0.045 * sr)
t = np.arange(n) / sr
rng = np.random.default_rng(7)
noise = rng.standard_normal(n)
noise = np.convolve(noise, np.ones(6) / 6, mode='same')
click = (noise * np.exp(-t * 160) * 0.5 + np.sin(2 * np.pi * 180 * t) * np.exp(-t * 90) * 0.35)
click = click / np.max(np.abs(click)) * 0.55
sf.write(os.path.join(out, 'click.wav'), click.astype(np.float32), sr)

with open(os.path.join(out, 'durations.json'), 'w') as f:
    json.dump({'voice': voice, 'durations': durations}, f, indent=2)
print('wrote', out)
