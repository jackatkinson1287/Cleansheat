"""Makes the demo's music bed and sound effects from scratch (no samples, nothing to license).
Run: python3 scripts/make-sounds.py  ->  <tmp>/importoro-vo/music.wav and sfx-*.wav
"""
import os, tempfile, wave
import numpy as np

SR = 48000
out = os.path.join(tempfile.gettempdir(), 'importoro-vo')
os.makedirs(out, exist_ok=True)
rng = np.random.default_rng(3)

def write(name, a):
    a = np.asarray(a, dtype=np.float64)
    if a.ndim == 1:
        a = np.stack([a, a], 1)
    a = a / max(1e-9, np.max(np.abs(a))) * 0.89
    with wave.open(os.path.join(out, name), 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((a * 32767).astype('<i2').tobytes())

def lowpass(x, cutoff):
    # One-pole low-pass, run twice for a gentler slope. cutoff may be an array (a sweep).
    c = np.broadcast_to(np.asarray(cutoff, dtype=np.float64), x.shape)
    k = 1 - np.exp(-2 * np.pi * c / SR)
    for _ in range(2):
        y = np.empty_like(x); acc = 0.0
        for i in range(len(x)):
            acc += k[i] * (x[i] - acc); y[i] = acc
        x = y
    return x

def midi(n): return 440.0 * 2 ** ((n - 69) / 12)
def env(n, a, r):
    t = np.arange(n) / SR
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / r)

# ---------- music: warm, calm, quietly upbeat. 96 BPM, Cmaj9 / Am9 / Fmaj9 / G6sus, 72 s ----------
BPM = 96; beat = 60 / BPM; bar = beat * 4; LEN = 72.0
N = int(LEN * SR); t = np.arange(N) / SR
mix = np.zeros((N, 2))
chords = [[48, 55, 59, 62, 64], [45, 52, 55, 59, 64], [41, 48, 52, 55, 60], [43, 50, 52, 57, 62]]
roots = [36, 33, 29, 31]
# Pad: two detuned soft saws per note, slow attack, filtered; one chord per bar.
for b in range(int(LEN / bar) + 1):
    s0 = int(b * bar * SR); n = int(bar * SR * 1.15)
    if s0 >= N: break
    n = min(n, N - s0); tt = np.arange(n) / SR
    ch = chords[b % 4]; pad = np.zeros((n, 2))
    for k, note in enumerate(ch):
        f = midi(note + 12)
        for d, side in ((-0.12, 0), (0.12, 1)):
            ph = (f * 2 ** (d / 12) * tt) % 1
            pad[:, side] += (2 * ph - 1) * 0.5 + np.sin(2 * np.pi * f * tt) * 0.5
    e = np.minimum(1, tt / 0.6) * np.minimum(1, (n / SR - tt) / 0.5)
    pad *= e[:, None] * 0.05
    mix[s0:s0 + n] += pad
mix[:, 0] = lowpass(mix[:, 0], 1500); mix[:, 1] = lowpass(mix[:, 1], 1500)
# Bass: round sine on beats 1 and 3.
for b in range(int(LEN / beat)):
    if b % 2: continue
    s0 = int(b * beat * SR); n = min(int(beat * 1.8 * SR), N - s0)
    if n <= 0: break
    f = midi(roots[(b // 4) % 4]); tt = np.arange(n) / SR
    x = np.sin(2 * np.pi * f * tt) + 0.25 * np.sin(4 * np.pi * f * tt)
    mix[s0:s0 + n] += (x * env(n, 0.01, 0.5) * 0.22)[:, None]
# Pluck arpeggio, eighth notes, from bar 2.
arp = [0, 2, 4, 3, 1, 3, 4, 2]
for i in range(int(LEN / (beat / 2))):
    st = i * beat / 2
    if st < bar * 2 - 0.01: continue
    s0 = int(st * SR); n = min(int(0.7 * SR), N - s0)
    if n <= 0: break
    ch = chords[int(st // bar) % 4]; f = midi(ch[arp[i % 8]] + 24); tt = np.arange(n) / SR
    x = np.sin(2 * np.pi * f * tt) * 0.7 + np.sin(4 * np.pi * f * tt) * 0.2 * np.exp(-tt * 9)
    pan = 0.5 + 0.35 * np.sin(i * 0.9)
    v = x * env(n, 0.003, 0.22) * 0.07
    mix[s0:s0 + n, 0] += v * (1 - pan); mix[s0:s0 + n, 1] += v * pan
# Drums from bar 3: soft kick on 1 and 3, light shaker on the off-beats, a rim on 2 and 4.
for b in range(int(LEN / beat) * 2):
    st = b * beat / 2
    if st < bar * 4 - 0.01: continue
    s0 = int(st * SR)
    if s0 >= N: break
    if b % 4 == 0:
        n = min(int(0.4 * SR), N - s0); tt = np.arange(n) / SR
        f = 48 + 70 * np.exp(-tt * 30)
        mix[s0:s0 + n] += (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 9) * 0.35)[:, None]
    if b % 2 == 1:
        n = min(int(0.06 * SR), N - s0)
        x = rng.standard_normal(n); x = x - lowpass(x, 6000)
        mix[s0:s0 + n] += (x * env(n, 0.002, 0.02) * 0.05)[:, None]
    if b % 4 == 2:
        n = min(int(0.12 * SR), N - s0); tt = np.arange(n) / SR
        x = rng.standard_normal(n) * 0.5 + np.sin(2 * np.pi * 1700 * tt)
        mix[s0:s0 + n] += (lowpass(x, 5000) * env(n, 0.001, 0.03) * 0.05)[:, None]
fade = np.minimum(1, t / 2.0) * np.minimum(1, (LEN - t) / 4.0)
mix *= fade[:, None]
write('music.wav', mix)

# ---------- sound effects ----------
def whoosh(dur=0.55, up=True):
    n = int(dur * SR); tt = np.arange(n) / SR
    x = rng.standard_normal(n)
    sweep = (300 + 5000 * (tt / dur) ** 1.6) if up else (5200 - 4900 * (tt / dur) ** 0.7)
    y = lowpass(x, sweep) - lowpass(x, sweep * 0.25)
    e = np.sin(np.pi * np.minimum(1, tt / dur)) ** 2
    return y * e
write('sfx-whoosh.wav', whoosh())
n = int(0.05 * SR); tt = np.arange(n) / SR
click = lowpass(rng.standard_normal(n), 3500) * np.exp(-tt * 180) + np.sin(2 * np.pi * 1200 * tt) * np.exp(-tt * 260) * 0.5
write('sfx-click.wav', click * 0.6)
# Success: two bell tones a fifth apart, gold and bright.
n = int(1.2 * SR); tt = np.arange(n) / SR; ding = np.zeros(n)
for st, f in ((0, midi(84)), (0.09, midi(91))):
    s = int(st * SR); u = tt[: n - s]
    ding[s:] += (np.sin(2 * np.pi * f * u) + 0.3 * np.sin(2 * np.pi * f * 2.76 * u) * np.exp(-u * 8)) * np.exp(-u * 3.2)
write('sfx-ding.wav', ding)
# Error: a low, short double thud, not alarming.
n = int(0.5 * SR); tt = np.arange(n) / SR; err = np.zeros(n)
for st in (0, 0.16):
    s = int(st * SR); u = tt[: n - s]
    err[s:] += np.sin(2 * np.pi * (110 + 40 * np.exp(-u * 20)) * u) * np.exp(-u * 14)
write('sfx-error.wav', err)
# Logo shimmer: a quick rising arpeggio with a soft tail.
n = int(1.6 * SR); tt = np.arange(n) / SR; sh = np.zeros(n)
for i, m in enumerate((72, 76, 79, 83, 86, 88)):
    s = int(i * 0.06 * SR); u = tt[: n - s]
    sh[s:] += np.sin(2 * np.pi * midi(m) * u) * np.exp(-u * 4) * (0.6 + i * 0.08)
sh = sh * np.minimum(1, tt / 0.01)
write('sfx-shimmer.wav', np.stack([sh, np.roll(sh, 240)], 1))
# Swoosh-in for cards and zooms, softer and lower than the transition whoosh.
write('sfx-swoosh.wav', whoosh(0.4, up=False) * 0.6)
# Pickaxe chinks while the miner digs: bright metal hits on stone, three across about a second.
def chink(seed):
    r = np.random.default_rng(seed); n = int(0.25 * SR); tt = np.arange(n) / SR
    x = sum(np.sin(2 * np.pi * f * tt) * np.exp(-tt * d) for f, d in ((2350 + r.integers(-80, 80), 38), (3910, 55), (5230, 70)))
    x = x * 0.5 + lowpass(r.standard_normal(n), 2500) * np.exp(-tt * 90) * 0.9
    return x
n = int(1.3 * SR); dig = np.zeros(n)
for i, st in enumerate((0.1, 0.5, 0.92)):
    s0 = int(st * SR); c = chink(i); dig[s0:s0 + len(c)] += c[: n - s0]
write('sfx-dig.wav', dig)
# Coins: a shower of small metallic pings that thins out, like coins landing.
n = int(1.6 * SR); tt = np.arange(n) / SR; cs = np.zeros((n, 2))
for i in range(38):
    st = 0.6 * (i / 38) ** 1.4 + rng.random() * 0.05; s0 = int(st * SR); m = n - s0; u = tt[:m]
    f = 3200 + rng.random() * 2600
    v = (np.sin(2 * np.pi * f * u) + 0.5 * np.sin(2 * np.pi * f * 1.48 * u)) * np.exp(-u * (18 + rng.random() * 20)) * (1 - i / 50)
    pan = rng.random(); cs[s0:, 0] += v * (1 - pan); cs[s0:, 1] += v * pan
write('sfx-coins.wav', cs)
print('wrote', out)
