// Mixes a recorded demo: voice lines, clicks and sound effects at the times record-demo.js logged,
// over a music bed that ducks under the voice. Sounds come from scripts/make-sounds.py.
//   node scripts/mix-demo.js wide   ->  <tmp>/importoro-demo-wide-mixed.webm (video copied, Opus audio)
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');

const mode = process.argv[2] || 'wide';
const tmp = os.tmpdir();
const video = path.join(tmp, 'importoro-demo-' + mode + '.webm');
const events = JSON.parse(fs.readFileSync(path.join(tmp, 'importoro-demo-' + mode + '-timeline.json'), 'utf8'));
const vo = path.join(tmp, 'importoro-vo');
const SFX_LEVEL = { click: 0.45, whoosh: 0.32, swoosh: 0.22, ding: 0.28, error: 0.42, shimmer: 0.3, dig: 0.3, coins: 0.26 };

const inputs = ['-i', video, '-i', path.join(vo, 'music.wav')];
const voice = [], fx = [];
let n = 2;
for (const e of events) {
  const id = e.type === 'say' ? e.id : e.type === 'click' ? 'click' : e.id;
  const file = e.type === 'say' ? path.join(vo, id + '.wav') : path.join(vo, 'sfx-' + id + '.wav');
  if (!fs.existsSync(file)) continue;
  inputs.push('-i', file);
  const ms = Math.max(0, Math.round(e.t * 1000));
  const chain = '[' + n + ':a]aresample=48000,aformat=channel_layouts=stereo,volume=' + (e.type === 'say' ? '1.0' : (SFX_LEVEL[id] || 0.3)) + ',adelay=' + ms + '|' + ms;
  (e.type === 'say' ? voice : fx).push(chain + '[x' + n + ']');
  e._label = '[x' + n + ']';
  n++;
}
const vl = events.filter((e) => e.type === 'say' && e._label).map((e) => e._label);
const fl = events.filter((e) => e.type !== 'say' && e._label).map((e) => e._label);
const filter = [
  ...voice, ...fx,
  // Voice: gentle clean-up and compression so every line sits at the same level.
  vl.join('') + 'amix=inputs=' + vl.length + ':normalize=0:dropout_transition=0,highpass=f=80,acompressor=threshold=0.12:ratio=3:attack=8:release=120:makeup=1.6,asplit=2[vox][key]',
  fl.join('') + 'amix=inputs=' + fl.length + ':normalize=0:dropout_transition=0[sfx]',
  // Music ducks about 9 dB while someone is talking, and comes back up in the gaps.
  '[1:a]aresample=48000,volume=0.32[mus]',
  '[mus][key]sidechaincompress=threshold=0.02:ratio=6:attack=30:release=450[duck]',
  '[vox][sfx][duck]amix=inputs=3:normalize=0:dropout_transition=0,loudnorm=I=-16:TP=-1.5:LRA=9,apad[aout]'
].join(';');
const out = path.join(tmp, 'importoro-demo-' + mode + '-mixed.webm');
execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', filter, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'libopus', '-b:a', '128k', '-shortest', out], { stdio: 'inherit' });
console.log('mixed', out);
