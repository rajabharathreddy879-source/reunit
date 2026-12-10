/**
 * Reunit data store. Seeded from data/seed.json and kept in memory.
 * The demo API runs as a single serverless function, so the state is shared
 * across requests while the instance is warm and reseeded on a cold start.
 */
'use strict';

const seedSource = require('../data/seed.json');

let state;
let seq = 1000;

function buildItem(raw, now) {
  return {
    id: raw.id,
    type: raw.type,
    title: raw.title,
    description: raw.description,
    category: raw.category || 'other',
    location: raw.location,
    occurredAt: new Date(now - (raw.occurredHoursAgo || 0) * 3600e3).toISOString(),
    reportedAt: new Date(now - (raw.reportedHoursAgo || 0) * 3600e3).toISOString(),
    reporter: raw.reporter,
    hidden: raw.hidden || null,
    image: raw.image || null,
    status: 'open',
    seed: true
  };
}

function reset() {
  const now = Date.now();
  state = {
    items: seedSource.items.map((raw) => buildItem(raw, now)),
    matches: [],
    claims: [],
    notifications: [],
    activity: []
  };
  seq = 1000;
}

function get() {
  if (!state) reset();
  return state;
}

function nextId(prefix) {
  return prefix + '-' + (++seq);
}

function now() {
  return new Date().toISOString();
}

function findItem(id) {
  return get().items.find((i) => i.id === id);
}

function findMatch(id) {
  return get().matches.find((m) => m.id === id);
}

/* ---- public (privacy-safe) views ---- */
function publicItem(item) {
  if (!item) return null;
  const { hidden, ...rest } = item;
  return rest;
}

function publicMatch(match) {
  if (!match) return null;
  const questions = (match.questions || []).map((q) => ({ id: q.id, question: q.question, kind: q.kind }));
  return { ...match, questions, expected: undefined, answers: undefined };
}

function snapshot() {
  const s = get();
  const open = s.items.filter((i) => i.status === 'open').length;
  return {
    items: s.items.map(publicItem),
    matches: s.matches.map(publicMatch),
    claims: s.claims,
    notifications: s.notifications,
    activity: s.activity.slice(-120),
    stats: {
      items: s.items.length,
      found: s.items.filter((i) => i.type === 'found').length,
      lost: s.items.filter((i) => i.type === 'lost').length,
      open,
      matches: s.matches.length,
      verified: s.matches.filter((m) => ['verified', 'claimed', 'returned'].includes(m.status)).length,
      returned: s.items.filter((i) => i.status === 'returned').length
    }
  };
}

reset();

module.exports = { get, reset, nextId, now, findItem, findMatch, snapshot, publicItem, publicMatch };
