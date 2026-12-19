// Lays the voiceover lines and click sounds onto a recorded demo, at the times record-demo.js logged.
//   node scripts/mix-demo.js wide   ->  <tmp>/cleansheet-demo-wide-mixed.webm (video copied, Opus audio)
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');

const mode = process.argv[2] || 'wide';
const tmp = os.tmpdir();
const video = path.join(tmp, 'cleansheet-demo-' + mode + '.webm');
const events = JSON.parse(fs.readFileSync(path.join(tmp, 'cleansheet-demo-' + mode + '-timeline.json'), 'utf8'));
const vo = path.join(tmp, 'cleansheet-vo');

const inputs = ['-i', video];
const parts = [];
let n = 1;
for (const e of events) {
  const file = e.type === 'say' ? path.join(vo, e.id + '.wav') : path.join(vo, 'click.wav');
  if (!fs.existsSync(file)) continue;
  inputs.push('-i', file);
  const ms = Math.max(0, Math.round(e.t * 1000));
  // Voice at full level, clicks a little under it.
  parts.push('[' + n + ':a]aresample=48000,aformat=channel_layouts=stereo,volume=' + (e.type === 'say' ? '1.0' : '0.6') + ',adelay=' + ms + '|' + ms + '[a' + n + ']');
  n++;
}
const labels = Array.from({ length: n - 1 }, (_, i) => '[a' + (i + 1) + ']').join('');
const filter = parts.join(';') + ';' + labels + 'amix=inputs=' + (n - 1) + ':normalize=0:dropout_transition=0,alimiter=limit=0.95,apad[aout]';
const out = path.join(tmp, 'cleansheet-demo-' + mode + '-mixed.webm');
execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', filter, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'libopus', '-b:a', '96k', '-shortest', out], { stdio: 'inherit' });
console.log('mixed', out);
