const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../assets/clients.js');

const one = { aaaaaa11: { name: 'Maple Bakery', data: { io_corrections: JSON.stringify({ amzn: { from: 'AMZN', name: 'Amazon' } }), io_qbo_cur: 'CAD' } } };

test('a backup comes back exactly as it was saved', () => {
  const b = K.readBackup(K.backup(one, { cs_codes: '{"Rent":"469"}' }));
  assert.deepEqual(b.clients, one);
  assert.deepEqual(b.general, { cs_codes: '{"Rent":"469"}' });
});

test('adding a backup never overwrites what is already here', () => {
  const from = K.readBackup(K.backup({
    bbbbbb22: { name: 'maple bakery', data: { io_corrections: JSON.stringify({ amzn: { from: 'AMZN', name: 'OLD' }, esso: { from: 'ESSO', name: 'Esso' } }), io_qbo_cur: 'USD' } },
    cccccc33: { name: 'Birch Co', data: {} },
  }, { io_qbo_type: 'SAVINGS' }));
  const m = K.merge(one, { io_qbo_type: 'CHECKING' }, from);
  assert.equal(m.added, 1);
  assert.deepEqual(K.list(m.clients).map((c) => c.name), ['Birch Co', 'Maple Bakery']);
  const d = m.clients.aaaaaa11.data;
  assert.equal(JSON.parse(d.io_corrections).amzn.name, 'Amazon');
  assert.equal(JSON.parse(d.io_corrections).esso.name, 'Esso');
  assert.equal(d.io_qbo_cur, 'CAD');
  assert.equal(m.general.io_qbo_type, 'CHECKING');
});

test('files that are not a backup are refused, and odd contents are dropped', () => {
  for (const t of ['', 'Date,Amount', '[]', '{}', '{"importoro":"settings"}']) assert.throws(() => K.readBackup(t), /isn’t an Importoro settings backup/);
  assert.throws(() => K.readBackup('{"importoro":"settings","version":2,"clients":{}}'), /newer version/);
  const b = K.readBackup('{"importoro":"settings","version":1,"clients":{"__proto__":{"name":"x"},"aaaaaa11":{"name":"  A  B ","data":{"evil":"1","io_corrections":"{\\"k\\":5,\\"j\\":{\\"name\\":\\"no from\\"},\\"ok\\":{\\"from\\":\\"X\\",\\"name\\":\\"Y\\",\\"z\\":{}}}","cs_codes":"not json"}},"bbbbbb22":{"name":7}}}');
  assert.deepEqual(b.clients, { aaaaaa11: { name: 'A B', data: { io_corrections: '{"ok":{"from":"X","name":"Y"}}', cs_codes: '{}' } } });
});
