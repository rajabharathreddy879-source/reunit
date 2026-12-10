/**
 * Unit tests for the Reunit intelligence layer.
 * Run with: npm test   (Node's built-in test runner, no dependencies)
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const text = require('../lib/text');
const fp = require('../lib/fingerprint');
const matching = require('../lib/matching');
const store = require('../lib/store');
const seed = require('../lib/seed-data');

/* ------------------------------------------------------------------ */
/* text utilities                                                      */
/* ------------------------------------------------------------------ */
test('normalize lowercases and strips punctuation', () => {
  assert.equal(text.normalize('  Black iPhone, 14! '), 'black iphone 14');
});

test('jaccard: identical is 1, disjoint is 0', () => {
  assert.equal(text.jaccard('navy blue backpack', 'navy blue backpack'), 1);
  assert.equal(text.jaccard('navy blue backpack', 'cracked phone screen'), 0);
});

test('jaccard ignores stopwords', () => {
  assert.equal(text.jaccard('the phone', 'a phone'), 1);
});

test('jaccard understands common synonyms (navy = blue, backpack = bag)', () => {
  assert.equal(text.jaccard('navy backpack', 'blue bag'), 1);
});

test('levenshtein computes edit distance', () => {
  assert.equal(text.levenshtein('kitten', 'sitting'), 3);
  assert.equal(text.levenshtein('library', 'library'), 0);
});

test('answerSimilarity: exact match is 1, unrelated is low', () => {
  assert.equal(text.answerSimilarity('black', 'black'), 1);
  assert.equal(text.answerSimilarity('navy blue', 'navy blue case'), 0.85); // containment bonus
  assert.ok(text.answerSimilarity('red', 'blue') < 0.2);
});

test('answerSimilarity rewards partial overlap', () => {
  const s = text.answerSimilarity('cracked screen blue case', 'cracked corner, blue OtterBox case');
  assert.ok(s > 0.2, `expected > 0.2, got ${s}`);
  assert.ok(s < 1);
});

test('cosineTfIdf is high for near-duplicates and low for unrelated text', () => {
  const corpus = ['black iphone cracked screen library', 'navy backpack laptop cafeteria', 'water bottle engineering lab'];
  const high = text.cosineTfIdf('black iphone with cracked screen', 'black iphone cracked screen library', corpus);
  const low = text.cosineTfIdf('black iphone with cracked screen', 'navy backpack laptop cafeteria', corpus);
  assert.ok(high > low);
});

/* ------------------------------------------------------------------ */
/* image fingerprinting                                                */
/* ------------------------------------------------------------------ */
test('hamming distance: identical hashes are 0', () => {
  assert.equal(fp.hamming('ff00', 'ff00'), 0);
  assert.equal(fp.hamming('ff00', '00ff'), 16); // 4 hex chars x 4 differing bits
});

test('imageSimilarity: identical fingerprints score 1', () => {
  const backpack = seed.items.find((i) => i.id === 'f-102').image.fingerprint;
  assert.equal(fp.imageSimilarity(backpack, backpack), 1);
});

test('imageSimilarity: different items score lower than identical ones', () => {
  const phone = seed.items.find((i) => i.id === 'f-101').image.fingerprint;
  const lostPhone = seed.items.find((i) => i.id === 'l-201').image.fingerprint;
  const backpack = seed.items.find((i) => i.id === 'f-102').image.fingerprint;

  const same = fp.imageSimilarity(phone, lostPhone);
  const different = fp.imageSimilarity(phone, backpack);
  assert.ok(same > 0.85, `same item should be high, got ${same}`);
  assert.ok(different < same, `different item (${different}) should be below same item (${same})`);
  assert.ok(different >= 0 && different <= 1);
});

test('imageSimilarity returns null when an image is missing', () => {
  const backpack = seed.items.find((i) => i.id === 'f-102').image.fingerprint;
  assert.equal(fp.imageSimilarity(backpack, null), null);
});

test('fingerprints carry 64-bit hashes and a 64-bin color signature', () => {
  const f = seed.items.find((i) => i.id === 'f-102').image.fingerprint;
  assert.equal(f.dhash.length, 16);
  assert.equal(f.ahash.length, 16);
  assert.equal(f.colors.length, 64);
  assert.ok(f.dominant.length > 0);
});

/* ------------------------------------------------------------------ */
/* matching engine                                                     */
/* ------------------------------------------------------------------ */
test('categorySimilarity: exact, related and unrelated', () => {
  assert.equal(matching.categorySimilarity('phone', 'phone'), 1);
  assert.equal(matching.categorySimilarity('phone', 'audio'), 0.6);
  assert.equal(matching.categorySimilarity('phone', 'umbrella'), 0.1);
});

test('categorySimilarity: a laptop found inside a bag is related', () => {
  assert.equal(matching.categorySimilarity('bag', 'laptop'), 0.5);
});

test('locationSimilarity matches at building level', () => {
  assert.equal(matching.locationSimilarity('Library - 2nd floor', 'Library - 1st floor'), 1);
  assert.ok(matching.locationSimilarity('Library', 'Parking Lot C') < 0.5);
});

test('timeSimilarity decays with the time gap', () => {
  const now = new Date().toISOString();
  const old = new Date(Date.now() - 100 * 3600e3).toISOString();
  assert.ok(matching.timeSimilarity(now, now) > 0.99);
  assert.ok(matching.timeSimilarity(now, old) < 0.3);
});

function pair(lostOverrides, foundOverrides) {
  const base = {
    id: 'x', type: 'lost', title: 'Black iPhone', description: 'black iphone with cracked screen',
    category: 'phone', location: 'Library', occurredAt: new Date().toISOString(),
    image: null, status: 'open'
  };
  const lost = { ...base, ...lostOverrides };
  const found = {
    ...base, id: 'y', type: 'found', title: 'Found phone', description: 'black iphone cracked screen',
    ...foundOverrides
  };
  return matching.scorePair(lost, found, [lost, found]);
}

test('scorePair: strong agreement scores high, everything different scores low', () => {
  const high = pair({}, {});
  const low = pair({}, {
    title: 'Black umbrella', description: 'broken umbrella in the lobby', category: 'umbrella',
    location: 'Parking Lot C', occurredAt: new Date(Date.now() - 200 * 3600e3).toISOString()
  });
  assert.ok(high.total > 0.7, `expected high match, got ${high.total}`);
  assert.ok(low.total < 0.45, `expected low match, got ${low.total}`);
  assert.ok(high.total > low.total);
});

test('scorePair explains itself with reasons', () => {
  const res = pair({}, {});
  assert.ok(res.reasons.length > 0);
  assert.ok(res.reasons.some((r) => r.includes('category')));
});

test('scorePair redistributes image weight when no image exists', () => {
  const res = pair({}, {});
  assert.equal(res.weights.image, 0);
  const sum = Object.values(res.weights).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `weights should sum to 1, got ${sum}`);
});

test('candidates only returns open items of the opposite type, best first', () => {
  const lost = store.get().items.find((i) => i.id === 'l-201');
  const ranked = matching.candidates(lost, store.get().items);
  assert.ok(ranked.length > 0);
  assert.ok(ranked.every((c) => c.item.type === 'found'));
  assert.ok(ranked.every((c) => c.item.status === 'open'));
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].total >= ranked[i].total);
  assert.equal(ranked[0].item.id, 'f-101'); // the phone
});

/* ------------------------------------------------------------------ */
/* store privacy                                                       */
/* ------------------------------------------------------------------ */
test('publicItem strips the finder\'s private details', () => {
  const phone = store.get().items.find((i) => i.id === 'f-101');
  assert.ok(phone.hidden);
  const pub = store.publicItem(phone);
  assert.equal(pub.hidden, undefined);
  assert.equal(pub.title, phone.title);
});

test('publicMatch hides expected answers', () => {
  require('../lib/agents').bootstrap(); // populate matches in this process
  const match = store.get().matches[0];
  const pub = store.publicMatch(match);
  assert.ok(match.questions[0].expected);
  assert.ok(pub.questions.every((q) => q.expected === undefined));
  assert.equal(pub.expected, undefined);
  assert.equal(pub.answers, undefined);
});
