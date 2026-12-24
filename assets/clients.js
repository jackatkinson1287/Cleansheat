/* Importoro: keeps each client's settings apart, so one client's corrections and account codes are
   never used on another's files. Everything is kept in this browser; the backup is a file the
   person saves themselves. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ImportoroClients = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The settings that belong to a client, by the name they're stored under.
  const MAPS = ['io_corrections', 'cs_codes', 'io_setups'], VALUES = ['io_qbo_type', 'io_qbo_acct', 'io_qbo_cur'];
  const SCOPED = new Set(MAPS.concat(VALUES));
  const MAX_NAME = 60;

  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function parse(text) { try { const v = JSON.parse(text); return isObject(v) ? v : {}; } catch (e) { return {}; } }
  function tidyName(name) { return String(name || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME); }
  function idFor(clients, name) {
    const n = tidyName(name).toLowerCase();
    return Object.keys(clients).find((id) => clients[id].name.toLowerCase() === n) || null;
  }
  function list(clients) {
    return Object.keys(clients).map((id) => ({ id, name: clients[id].name })).sort((a, b) => a.name.localeCompare(b.name));
  }

  // One saved entry from a backup file: plain text, numbers and yes/no only, in the shape we wrote it.
  function safeEntry(v) {
    if (typeof v === 'string') return v.slice(0, 500);
    if (!isObject(v)) return null;
    const out = {};
    for (const k of Object.keys(v)) if (k !== '__proto__' && (typeof v[k] === 'string' || typeof v[k] === 'boolean')) out[k] = typeof v[k] === 'string' ? v[k].slice(0, 500) : v[k];
    return out;
  }
  function safeData(data) {
    const out = {};
    if (!isObject(data)) return out;
    for (const k of MAPS) {
      if (typeof data[k] !== 'string') continue;
      const from = parse(data[k]), to = {};
      for (const e of Object.keys(from)) {
        const v = e === '__proto__' ? null : safeEntry(from[e]);
        if (v === null || (k === 'cs_codes') !== (typeof v === 'string')) continue;
        if (k === 'io_corrections' && typeof v.from !== 'string') continue;
        if (k === 'io_setups' && typeof v.name !== 'string') continue;
        to[e] = v;
      }
      out[k] = JSON.stringify(to);
    }
    for (const k of VALUES) if (typeof data[k] === 'string') out[k] = data[k].slice(0, 20);
    return out;
  }

  function backup(clients, general, now) {
    return JSON.stringify({ importoro: 'settings', version: 1, saved: (now || new Date()).toISOString(), general, clients }, null, 1);
  }
  /* Reads a backup file. Throws a message for the person when it isn't one. */
  function readBackup(text) {
    let b; try { b = JSON.parse(text); } catch (e) { b = null; }
    if (!isObject(b) || b.importoro !== 'settings' || !isObject(b.clients)) throw new Error('This isn’t an Importoro settings backup. Choose the file that starts with “importoro-settings”.');
    if (b.version !== 1) throw new Error('This backup was made by a newer version of Importoro. Reload this page and try again.');
    const clients = {};
    for (const id of Object.keys(b.clients)) {
      const c = b.clients[id], name = tidyName(c && typeof c.name === 'string' ? c.name : '');
      if (/^[a-z0-9]{6,24}$/.test(id) && name) clients[id] = { name, data: safeData(c.data) };
    }
    return { clients, general: safeData(b.general) };
  }
  // Adds what's missing and keeps everything that's already here.
  function mergeData(mine, theirs) {
    const out = Object.assign({}, theirs, mine);
    for (const k of MAPS) if (own(mine, k) && own(theirs, k)) out[k] = JSON.stringify(Object.assign({}, parse(theirs[k]), parse(mine[k])));
    return out;
  }
  function merge(clients, general, from) {
    const next = Object.assign({}, clients);
    let added = 0;
    for (const id of Object.keys(from.clients)) {
      const c = from.clients[id], here = own(next, id) ? id : idFor(next, c.name);
      if (here) next[here] = { name: next[here].name, data: mergeData(next[here].data, c.data) };
      else { next[id] = c; added++; }
    }
    return { clients: next, general: mergeData(general, from.general), added };
  }

  return { SCOPED, MAX_NAME, tidyName, idFor, list, backup, readBackup, merge };
}));
