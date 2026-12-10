/**
 * Reunit matching engine: scores a lost report against found reports using
 * text, image fingerprint, category, location and time signals.
 */
'use strict';

const text = require('./text');
const fp = require('./fingerprint');

const MATCH_THRESHOLD = 0.55;

const BASE_WEIGHTS = { text: 0.45, image: 0.25, category: 0.15, location: 0.1, time: 0.05 };

const CATEGORY_GROUPS = [
  ['phone', 'audio', 'charger', 'calculator', 'laptop'],
  ['bag', 'wallet', 'keys', 'id-card', 'glasses'],
  ['clothing', 'bottle', 'umbrella']
];

// Things that are typically carried inside other things: a laptop reported
// lost may well be found inside a backpack.
const CONTAINER_PAIRS = [
  ['bag', 'laptop'], ['bag', 'charger'], ['bag', 'audio'], ['bag', 'phone'],
  ['bag', 'wallet'], ['bag', 'keys'], ['bag', 'id-card'], ['bag', 'bottle'], ['bag', 'glasses']
];

function categorySimilarity(a, b) {
  a = (a || 'other').toLowerCase();
  b = (b || 'other').toLowerCase();
  if (a === b) return 1;
  const group = CATEGORY_GROUPS.find((g) => g.includes(a) && g.includes(b));
  if (group) return 0.6;
  const container = CONTAINER_PAIRS.some(([x, y]) => (a === x && b === y) || (a === y && b === x));
  return container ? 0.5 : 0.1;
}

function locationSimilarity(a, b) {
  if (!a || !b) return 0;
  const na = text.normalize(a), nb = text.normalize(b);
  const building = (s) => s.split(/\s[-–]\s| - /)[0];
  const full = text.jaccard(na, nb);
  const buildingScore = text.fuzzyRatio(building(na), building(nb));
  const contained = na.includes(nb) || nb.includes(na) ? 0.9 : 0;
  return Math.max(full, buildingScore, contained);
}

function timeSimilarity(isoA, isoB) {
  const a = Date.parse(isoA), b = Date.parse(isoB);
  if (isNaN(a) || isNaN(b)) return 0.5;
  const hours = Math.abs(a - b) / 3600e3;
  return Math.exp(-hours / 60);
}

function textSimilarity(lost, found, corpus) {
  const a = `${lost.title} ${lost.title} ${lost.description}`;
  const b = `${found.title} ${found.title} ${found.description}`;
  const cos = text.cosineTfIdf(a, b, corpus);
  const jac = text.jaccard(a, b);
  return 0.7 * cos + 0.3 * jac;
}

function scorePair(lost, found, allItems) {
  const corpus = allItems.map((i) => `${i.title} ${i.title} ${i.description}`);
  const scores = {
    text: textSimilarity(lost, found, corpus),
    image: fp.imageSimilarity(lost.image && lost.image.fingerprint, found.image && found.image.fingerprint),
    category: categorySimilarity(lost.category, found.category),
    location: locationSimilarity(lost.location, found.location),
    time: timeSimilarity(lost.occurredAt, found.occurredAt)
  };

  // Redistribute image weight proportionally when no image evidence exists.
  const weights = { ...BASE_WEIGHTS };
  if (scores.image == null) {
    const others = Object.keys(BASE_WEIGHTS).filter((k) => k !== 'image');
    const total = others.reduce((s, k) => s + BASE_WEIGHTS[k], 0);
    for (const k of others) weights[k] = BASE_WEIGHTS[k] + (BASE_WEIGHTS.image * BASE_WEIGHTS[k]) / total;
    weights.image = 0;
    scores.image = 0;
  }

  let total = 0;
  for (const k of Object.keys(weights)) total += weights[k] * (scores[k] || 0);

  const reasons = [];
  if (scores.text >= 0.35) reasons.push('descriptions overlap strongly');
  if (scores.image >= 0.75) reasons.push(`image fingerprints ${Math.round(scores.image * 100)}% similar`);
  if (scores.category === 1) reasons.push(`same category (${lost.category})`);
  else if (scores.category >= 0.6) reasons.push('related categories');
  if (scores.location >= 0.8) reasons.push('same location');
  if (scores.time >= 0.7) reasons.push('seen around the same time');

  return {
    total: Math.round(total * 1000) / 1000,
    scores: {
      text: Math.round(scores.text * 1000) / 1000,
      image: Math.round(scores.image * 1000) / 1000,
      category: Math.round(scores.category * 1000) / 1000,
      location: Math.round(scores.location * 1000) / 1000,
      time: Math.round(scores.time * 1000) / 1000
    },
    weights,
    reasons
  };
}

/** Ranked candidates of the opposite type for an item. */
function candidates(item, allItems) {
  const opposite = item.type === 'lost' ? 'found' : 'lost';
  return allItems
    .filter((i) => i.type === opposite && i.id !== item.id && i.status === 'open')
    .map((other) => {
      const lost = item.type === 'lost' ? item : other;
      const found = item.type === 'lost' ? other : item;
      const scored = scorePair(lost, found, allItems);
      return { item: other, ...scored };
    })
    .sort((a, b) => b.total - a.total);
}

module.exports = { MATCH_THRESHOLD, scorePair, candidates, categorySimilarity, locationSimilarity, timeSimilarity };
