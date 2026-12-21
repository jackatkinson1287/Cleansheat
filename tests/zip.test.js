const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { makeZip, crc32 } = require('../assets/zip.js');

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('a zip of cleaned files opens with a standard unzip tool, names and contents intact', () => {
  const files = [
    { name: 'rbc-march_cleaned.csv', text: 'Date,Description,Amount\r\n03/01/2026,Café,-4.50\r\n' },
    { name: 'rbc-april_cleaned.csv', text: 'Date,Description,Amount\r\n04/01/2026,Rent,-950.00\r\n' },
    { name: 'rbc-march_cleaned.csv', text: 'duplicate name\r\n' },
  ];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'io-zip-'));
  const zp = path.join(dir, 'out.zip');
  fs.writeFileSync(zp, makeZip(files));
  const py = 'import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps({i.filename: z.read(i).decode("utf-8") for i in z.infolist()}))';
  const got = JSON.parse(execFileSync('python3', ['-c', py, zp], { encoding: 'utf8' }));
  assert.deepEqual(Object.keys(got), ['rbc-march_cleaned.csv', 'rbc-april_cleaned.csv', 'rbc-march_cleaned (2).csv']);
  assert.equal(got['rbc-march_cleaned.csv'], files[0].text);
  assert.equal(got['rbc-march_cleaned (2).csv'], 'duplicate name\r\n');
});
