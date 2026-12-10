/**
 * Integration tests for the Reunit API workflow: report -> match ->
 * verify -> claim -> pickup, plus validation and rejection paths.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handle } = require('../lib/router');
const seed = require('../lib/seed-data');

/** Calls the API handler exactly like server.js does, with a fake response. */
function call(method, path, body) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
      end(payload) {
        let data = payload;
        try { data = JSON.parse(payload); } catch (_) { /* keep raw */ }
        resolve({ status: this.statusCode, body: data, headers: this.headers });
      }
    };
    handle({ url: path, method }, res, body).catch(reject);
  });
}

const getState = () => call('GET', '/api/state');

async function reset() {
  const r = await call('POST', '/api/reset');
  assert.equal(r.status, 200);
}

test.beforeEach(reset);

test('GET /api/state returns the seeded dataset', async () => {
  const { status, body } = await getState();
  assert.equal(status, 200);
  assert.equal(body.items.length, 19);
  assert.equal(body.matches.length, 7);
  assert.equal(body.stats.lost, 7);
  assert.equal(body.stats.found, 12);
  assert.ok(body.activity.length > 0);
  assert.ok(body.notifications.length > 0);
  assert.equal(body.ai.semanticGrading, false); // no API key in the test env
});

test('state never exposes private details or expected answers', async () => {
  const { body } = await getState();
  assert.ok(body.items.every((i) => i.hidden === undefined));
  assert.ok(body.matches.every((m) => m.questions.every((q) => q.expected === undefined)));
});

test('POST /api/reports rejects invalid payloads', async () => {
  const missing = await call('POST', '/api/reports', { type: 'lost' });
  assert.equal(missing.status, 400);
  assert.match(missing.body.error, /required/);

  const badType = await call('POST', '/api/reports', {
    type: 'stolen', title: 'x', description: 'y', location: 'z',
    reporter: { name: 'A', email: 'a@b.c' }
  });
  assert.equal(badType.status, 400);

  const badFp = await call('POST', '/api/reports', {
    type: 'lost', title: 'x', description: 'y', location: 'z',
    reporter: { name: 'A', email: 'a@b.c' }, image: { fingerprint: { dhash: 'zz' } }
  });
  assert.equal(badFp.status, 400);
});

test('unknown routes return 404', async () => {
  const r = await call('GET', '/api/nope');
  assert.equal(r.status, 404);
});

test('a new lost report is classified and matched against found items', async () => {
  const phoneFp = seed.items.find((i) => i.id === 'f-101').image.fingerprint;
  const r = await call('POST', '/api/reports', {
    type: 'lost',
    title: 'My black iPhone is missing',
    description: 'Lost a black iphone with a cracked screen and a blue case near the library study rooms.',
    location: 'Library',
    reporter: { name: 'Test User', email: 'test@campus.edu' },
    image: { fingerprint: phoneFp }
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.item.category, 'phone'); // inferred by the intake agent
  assert.ok(r.body.matches.length >= 1);
  assert.equal(r.body.matches[0].lostId, r.body.item.id);
  assert.equal(r.body.matches[0].foundId, 'f-101');
  assert.ok(r.body.matches[0].score >= 0.55);
  assert.equal(r.body.matches[0].status, 'pending_verification');
  assert.ok(r.body.matches[0].questions.length > 0);
});

test('intake prefers title keywords when the description is ambiguous', async () => {
  const r = await call('POST', '/api/reports', {
    type: 'found',
    title: 'Navy backpack found',
    description: 'It contains a laptop, a charger and a water bottle.',
    location: 'Student Union',
    reporter: { name: 'Test User', email: 'test@campus.edu' }
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.item.category, 'bag');
});

test('a found backpack still matches its lost report when described differently', async () => {
  const r = await call('POST', '/api/reports', {
    type: 'found',
    title: 'Navy JanSport backpack found at the union',
    description: 'Navy blue JanSport backpack with a red carabiner, found in the student union cafeteria. Has a laptop inside.',
    location: 'Student Union - cafeteria',
    reporter: { name: 'Test User', email: 'test@campus.edu' }
  });
  assert.equal(r.status, 201);
  assert.ok(r.body.matches.length >= 1, 'expected at least one match');
  assert.ok(r.body.matches.some((m) => m.lostId === 'l-202'));
  assert.ok(r.body.matches[0].score >= 0.55);
});

test('wrong ownership answers are rejected, right answers verify and create a claim', async () => {
  const state = await getState();
  const match = state.body.matches.find((m) => m.lostId === 'l-201');
  assert.ok(match, 'expected the seeded phone match');

  const phone = seed.items.find((i) => i.id === 'f-101');
  const expected = {
    color: phone.hidden.color,
    marks: phone.hidden.marks,
    contents: phone.hidden.contents
  };

  const wrong = await call('POST', `/api/matches/${match.id}/verify`, {
    answers: match.questions.map((q) => ({ questionId: q.id, answer: 'definitely not it' }))
  });
  assert.equal(wrong.status, 200);
  assert.equal(wrong.body.passed, false);
  assert.equal(wrong.body.claim, undefined);

  const right = await call('POST', `/api/matches/${match.id}/verify`, {
    answers: match.questions.map((q) => ({ questionId: q.id, answer: expected[q.kind] }))
  });
  assert.equal(right.status, 200);
  assert.equal(right.body.passed, true, JSON.stringify(right.body.verification));
  assert.ok(right.body.verification.score >= 0.55);
  assert.ok(right.body.claim);
  assert.match(right.body.claim.code, /^RU-/);
  assert.equal(right.body.claim.status, 'ready_for_pickup');

  const after = await getState();
  const updated = after.body.matches.find((m) => m.id === match.id);
  assert.equal(updated.status, 'verified');

  const pickup = await call('POST', `/api/matches/${match.id}/confirm`);
  assert.equal(pickup.status, 200);
  assert.equal(pickup.body.claim.status, 'returned');

  const final = await getState();
  assert.equal(final.body.matches.find((m) => m.id === match.id).status, 'returned');
  assert.ok(final.body.stats.returned >= 1);
});

test('a match can be dismissed', async () => {
  const state = await getState();
  const match = state.body.matches.find((m) => m.status === 'pending_verification');
  const r = await call('POST', `/api/matches/${match.id}/reject`);
  assert.equal(r.status, 200);
  const after = await getState();
  assert.equal(after.body.matches.find((m) => m.id === match.id).status, 'rejected');
});

test('verifying a dismissed match fails cleanly', async () => {
  const state = await getState();
  const match = state.body.matches[0];
  await call('POST', `/api/matches/${match.id}/reject`);
  const r = await call('POST', `/api/matches/${match.id}/verify`, { answers: [{ questionId: 'q1', answer: 'x' }] });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /not awaiting verification/);
});

test('verify requires an answers array', async () => {
  const state = await getState();
  const match = state.body.matches[0];
  const r = await call('POST', `/api/matches/${match.id}/verify`, {});
  assert.equal(r.status, 400);
});

test('POST /api/notifications/read marks everything read', async () => {
  const before = await getState();
  assert.ok(before.body.notifications.some((n) => !n.read));
  await call('POST', '/api/notifications/read');
  const after = await getState();
  assert.ok(after.body.notifications.every((n) => n.read));
});

test('POST /api/reset restores the demo baseline', async () => {
  await call('POST', '/api/matches/mch-1002/reject');
  await reset();
  const { body } = await getState();
  assert.equal(body.matches.length, 7);
  assert.ok(body.matches.every((m) => m.status === 'pending_verification'));
});
