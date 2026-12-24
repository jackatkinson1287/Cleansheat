// A pretend D1 database (real SQLite, in memory) and a mailbox, for the account tests.
const fs = require('fs');
const path = require('path');

function mockAccounts() {
  const { DatabaseSync } = require('node:sqlite'); // Node 22.13+
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;' + fs.readFileSync(path.join(__dirname, '../worker/schema.sql'), 'utf8'));
  const prepare = (sql) => {
    const make = (args) => ({
      bind: (...a) => make(a),
      first: async () => db.prepare(sql).get(...args) || null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    });
    return make([]);
  };
  const mail = [];
  return {
    db, mail,
    env: { DB: { prepare, batch: async (list) => { for (const s of list) await s.run(); } }, EMAIL: { send: async (m) => { mail.push(m); } }, MAIL_FROM: 'hello@example.com' },
    code: (to) => { const m = mail.filter((x) => x.to === to).pop(); return m && (/\b\d{6}\b/.exec(m.text) || [])[0]; },
  };
}
module.exports = { mockAccounts };
