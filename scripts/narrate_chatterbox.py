"""Makes the demo voiceover with Chatterbox (Resemble AI, MIT licence), run locally on the CPU.

Setup (once): pip install chatterbox-tts. Weights download from huggingface.co on first run.
Run: python scripts/narrate_chatterbox.py [reference.wav]  ->  <tmp>/cleansheet-vo/<id>.wav, click.wav, durations.json
With a reference clip, the voice follows that speaker; without one, Chatterbox's built-in voice is used.
"""
import json, os, sys, tempfile
import numpy as np
import soundfile as sf
import torch
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vo_lines import LINES
from chatterbox.tts import ChatterboxTTS

ref = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] != '-' else None
only = sys.argv[2].split(',') if len(sys.argv) > 2 else None
out = os.environ.get('VO_OUT') or os.path.join(tempfile.gettempdir(), 'cleansheet-vo')
os.makedirs(out, exist_ok=True)
torch.manual_seed(11)
model = ChatterboxTTS.from_pretrained(device='cpu')
durations = {}
for key, text in LINES:
    if only and key not in only:
        continue
    # A little expression, slightly slower pacing: friendlier, less robotic.
    wav = model.generate(text, audio_prompt_path=ref, exaggeration=0.55, cfg_weight=0.45, temperature=0.7)
    a = wav.squeeze(0).numpy()
    # Trim leading/trailing silence so scene timing stays tight.
    idx = np.where(np.abs(a) > 0.01)[0]
    if len(idx):
        a = a[max(0, idx[0] - 1200): idx[-1] + 2400]
    sf.write(os.path.join(out, key + '.wav'), a, model.sr)
    durations[key] = round(len(a) / model.sr, 3)
    print(key, durations[key], flush=True)

if not only:
    sr = 48000
    n = int(0.045 * sr)
    t = np.arange(n) / sr
    rng = np.random.default_rng(7)
    noise = np.convolve(rng.standard_normal(n), np.ones(6) / 6, mode='same')
    click = noise * np.exp(-t * 160) * 0.5 + np.sin(2 * np.pi * 180 * t) * np.exp(-t * 90) * 0.35
    sf.write(os.path.join(out, 'click.wav'), (click / np.max(np.abs(click)) * 0.55).astype(np.float32), sr)
    with open(os.path.join(out, 'durations.json'), 'w') as f:
        json.dump({'voice': 'chatterbox' + (':' + os.path.basename(ref) if ref else ''), 'durations': durations}, f, indent=2)
print('wrote', out)
