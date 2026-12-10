/**
 * Reunit text intelligence: tokenization, tf-idf cosine similarity,
 * fuzzy string ratios and answer grading helpers. No dependencies.
 */
'use strict';

const STOPWORDS = new Set(('a an the and or but if then else of in on at to for from by with without my mine your our their ' +
  'is are was were be been being it its this that these those i me we you he she they them as into over under about ' +
  'near around somewhere lost found missing item items thing things please help').split(' '));

// Common ways the same attribute is described on the two sides of a report.
const SYNONYMS = {
  navy: 'blue', dark: 'black', grey: 'gray', burgundy: 'red', maroon: 'red',
  iphone: 'phone', smartphone: 'phone', mobile: 'phone', pixel: 'phone', samsung: 'phone',
  airpods: 'earbuds', earbud: 'earbuds', headphones: 'earbuds', buds: 'earbuds',
  backpack: 'bag', rucksack: 'bag', satchel: 'bag', purse: 'wallet',
  flask: 'bottle', tumbler: 'bottle', sweatshirt: 'hoodie', jacket: 'hoodie',
  keyring: 'keys', keychain: 'keys', specs: 'glasses', spectacles: 'glasses'
};

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s#&+.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text) {
  return normalize(text)
    .split(' ')
    .map((t) => SYNONYMS[t] || t)
    .filter((t) => t && t.length > 1 && !STOPWORDS.has(t));
}

function termFreq(tokens) {
  const tf = new Map();
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
  return tf;
}

function cosineTfIdf(docA, docB, corpus) {
  const toksA = tokenize(docA), toksB = tokenize(docB);
  if (!toksA.length || !toksB.length) return 0;
  const tfA = termFreq(toksA), tfB = termFreq(toksB);
  const docs = (corpus || []).map((d) => new Set(tokenize(d)));
  const df = (term) => docs.filter((d) => d.has(term)).length;
  const N = Math.max(1, docs.length);
  const idf = (term) => Math.log(1 + N / (1 + df(term)));
  let dot = 0, na = 0, nb = 0;
  for (const [t, f] of tfA) { const w = f * idf(t); na += w * w; }
  for (const [t, f] of tfB) { const w = f * idf(t); nb += w * w; }
  for (const [t, f] of tfA) {
    const g = tfB.get(t);
    if (g) dot += f * idf(t) * g * idf(t);
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function jaccard(a, b) {
  const sa = new Set(tokenize(a)), sb = new Set(tokenize(b));
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const t of sa) if (sb.has(t)) inter++;
  return inter / (sa.size + sb.size - inter);
}

function levenshtein(a, b) {
  a = normalize(a); b = normalize(b);
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function fuzzyRatio(a, b) {
  const maxLen = Math.max(normalize(a).length, normalize(b).length);
  if (!maxLen) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

/** Similarity of a short free-text answer to an expected value (0..1). */
function answerSimilarity(answer, expected) {
  const a = normalize(answer), e = normalize(expected);
  if (!a && !e) return 1;
  if (!a || !e) return 0;
  if (a === e) return 1;
  const tokenJ = jaccard(a, e);
  const fuzzy = fuzzyRatio(a, e);
  const contained = a.includes(e) || e.includes(a) ? 0.85 : 0;
  return Math.max(tokenJ * 0.8 + fuzzy * 0.2, contained);
}

function titleCase(s) {
  return String(s || '').replace(/\b\w/g, (c) => c.toUpperCase());
}

module.exports = { normalize, tokenize, cosineTfIdf, jaccard, levenshtein, fuzzyRatio, answerSimilarity, titleCase };
