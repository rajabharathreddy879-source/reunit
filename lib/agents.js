/**
 * Reunit agentic workflow.
 *
 * An orchestrator routes every report through specialized agents:
 *   Intake -> Vision -> Matching -> Verification -> Notification -> Recovery
 * Each agent appends to the shared activity log, which the dashboard streams.
 */
'use strict';

const store = require('./store');
const matching = require('./matching');
const text = require('./text');
const llm = require('./llm');

/* ------------------------------------------------------------------ */
/* activity log                                                        */
/* ------------------------------------------------------------------ */
function log(agent, action, detail, extra) {
  const entry = {
    id: store.nextId('act'),
    agent,
    action,
    detail,
    at: store.now(),
    ...extra
  };
  store.get().activity.push(entry);
  return entry;
}

function notify(user, title, body, matchId) {
  const n = { id: store.nextId('ntf'), user, title, body, matchId: matchId || null, read: false, at: store.now() };
  store.get().notifications.unshift(n);
  return n;
}

/* ------------------------------------------------------------------ */
/* Intake agent - normalizes and enriches incoming reports              */
/* ------------------------------------------------------------------ */
const CATEGORY_HINTS = {
  phone: ['iphone', 'phone', 'samsung', 'pixel', 'mobile', 'smartphone'],
  laptop: ['laptop', 'macbook', 'thinkpad', 'notebook computer'],
  audio: ['airpod', 'earbud', 'headphone', 'earphone', 'buds'],
  bag: ['backpack', 'bag', 'rucksack', 'satchel'],
  wallet: ['wallet', 'purse'],
  keys: ['key', 'keys', 'keyring', 'keychain'],
  'id-card': ['id card', 'student id', 'identity card', 'badge', 'lanyard'],
  bottle: ['bottle', 'flask', 'tumbler'],
  clothing: ['hoodie', 'jacket', 'sweater', 'coat', 'cap', 'hat'],
  umbrella: ['umbrella'],
  glasses: ['glasses', 'eyeglasses', 'spectacles', 'sunglasses'],
  calculator: ['calculator', 'ti-84', 'ti-83'],
  charger: ['charger', 'cable', 'adapter', 'power brick']
};

function inferCategory(title, description) {
  const t = text.normalize(title);
  const d = text.normalize(description);
  let best = 'other', bestScore = 0;
  for (const [cat, hints] of Object.entries(CATEGORY_HINTS)) {
    let score = 0;
    for (const h of hints) {
      if (t.includes(h)) score += 2;      // the title is the strongest signal
      else if (d.includes(h)) score += 1;
    }
    if (score > bestScore) { best = cat; bestScore = score; }
  }
  return best;
}

function intakeAgent(report) {
  const inferred = report.category && report.category !== 'auto' ? report.category : inferCategory(report.title, report.description);
  const clean = { ...report, category: inferred, title: report.title.trim(), location: report.location.trim() };
  log('Intake Agent', 'Normalized report', `"${clean.title}" classified as ${inferred}${report.category ? '' : ' (inferred)'}${report.image ? ' with image attached' : ''}`);
  return clean;
}

/* ------------------------------------------------------------------ */
/* Vision agent - analyses the image fingerprint                       */
/* ------------------------------------------------------------------ */
function visionAgent(item) {
  const f = item.image && item.image.fingerprint;
  if (!f) {
    log('Vision Agent', 'No image evidence', 'Skipped image analysis; matching will rely on text signals', { itemId: item.id });
    return;
  }
  log('Vision Agent', 'Computed perceptual fingerprint',
    `64-bit dHash + color signature; dominant palette: ${f.dominant.join(', ')}`, { itemId: item.id });
}

/* ------------------------------------------------------------------ */
/* Verification agent - generates and grades ownership questions       */
/* ------------------------------------------------------------------ */
const QUESTION_TEXT = {
  color: 'What is the main color of the item?',
  marks: 'Describe any distinguishing marks, stickers, scratches or damage on it.',
  contents: 'What was inside it (or attached to it) when it was found?'
};

function buildQuestions(found) {
  const h = found.hidden || {};
  const questions = [];
  if (h.color) questions.push({ id: 'q1', kind: 'color', question: QUESTION_TEXT.color, expected: h.color });
  if (h.marks) questions.push({ id: 'q2', kind: 'marks', question: QUESTION_TEXT.marks, expected: h.marks });
  if (h.contents && text.normalize(h.contents) !== 'n a') {
    questions.push({ id: 'q3', kind: 'contents', question: QUESTION_TEXT.contents, expected: h.contents });
  }
  if (!questions.length) {
    questions.push(
      { id: 'q1', kind: 'location', question: 'Where exactly do you believe you lost it?', expected: found.location },
      { id: 'q2', kind: 'description', question: 'Describe the item in your own words.', expected: found.description }
    );
  }
  return questions;
}

async function verificationAgent(match, answers) {
  const details = await Promise.all(match.questions.map(async (q) => {
    const given = (answers || []).find((a) => a.questionId === q.id);
    const answer = given ? given.answer : '';
    let similarity = text.answerSimilarity(answer, q.expected);
    let engine = 'token';
    if (llm.enabled() && answer && answer.trim()) {
      const semantic = await llm.gradeAnswer({ question: q.question, expected: q.expected, answer });
      if (semantic != null) { similarity = semantic; engine = 'gemini'; }
    }
    return {
      questionId: q.id,
      kind: q.kind,
      similarity: Math.round(similarity * 100) / 100,
      passed: similarity >= 0.5,
      engine
    };
  }));
  const score = details.reduce((s, d) => s + d.similarity, 0) / Math.max(1, details.length);
  const colorDetail = details.find((d) => d.kind === 'color');
  const passed = score >= 0.55 && (!colorDetail || colorDetail.similarity >= 0.4);
  const semantic = details.some((d) => d.engine === 'gemini');
  return { score: Math.round(score * 100) / 100, details, passed, semantic };
}

/* ------------------------------------------------------------------ */
/* Matching agent - scores candidates and opens match cases             */
/* ------------------------------------------------------------------ */
function matchingAgent(item) {
  const state = store.get();
  const ranked = matching.candidates(item, state.items);
  const top = ranked.slice(0, 3);
  log('Matching Agent', 'Scored candidates',
    top.length
      ? top.map((c) => `${c.item.title} (${Math.round(c.total * 100)}%)`).join(', ')
      : 'no open items of the opposite type to compare against',
    { itemId: item.id });

  const created = [];
  for (const cand of ranked.slice(0, 2)) {
    if (cand.total < matching.MATCH_THRESHOLD) continue;
    const lost = item.type === 'lost' ? item : cand.item;
    const found = item.type === 'lost' ? cand.item : item;
    const exists = state.matches.find((m) => m.lostId === lost.id && m.foundId === found.id && m.status !== 'rejected');
    if (exists) continue;

    const match = {
      id: store.nextId('mch'),
      lostId: lost.id,
      foundId: found.id,
      score: cand.total,
      breakdown: { scores: cand.scores, weights: cand.weights, reasons: cand.reasons },
      status: 'pending_verification',
      questions: buildQuestions(found),
      verification: null,
      createdAt: store.now()
    };
    state.matches.unshift(match);
    log('Matching Agent', 'Potential match opened',
      `${Math.round(cand.total * 100)}% confidence: "${lost.title}" <-> "${found.title}"${cand.reasons.length ? ' (' + cand.reasons.join('; ') + ')' : ''}`,
      { itemId: item.id, matchId: match.id });
    created.push(match);
  }
  return created;
}

/* ------------------------------------------------------------------ */
/* Notification agent                                                  */
/* ------------------------------------------------------------------ */
function notificationAgent(match) {
  const state = store.get();
  const lost = store.findItem(match.lostId);
  const found = store.findItem(match.foundId);
  notify(lost.reporter, `Possible match for "${lost.title}"`,
    `A found item "${found.title}" matches your report with ${Math.round(match.score * 100)}% confidence. Answer a few ownership questions to verify it.`,
    match.id);
  notify(found.reporter, `Someone may have reported "${found.title}"`,
    `${lost.reporter.name} filed a lost report that matches the item you found. Ownership verification is in progress.`,
    match.id);
  log('Notification Agent', 'Alerts sent',
    `notified ${lost.reporter.name} and ${found.reporter.name} about match ${match.id}`, { matchId: match.id });
}

/* ------------------------------------------------------------------ */
/* Recovery agent - coordinates the hand-off                           */
/* ------------------------------------------------------------------ */
function recoveryAgent(match) {
  const state = store.get();
  const claim = {
    id: store.nextId('clm'),
    matchId: match.id,
    status: 'ready_for_pickup',
    pickup: {
      location: 'Campus Security Desk - Student Center, Room 108',
      hours: 'Monday-Friday, 9:00-17:00',
      instructions: 'Bring your student ID and the claim code below. The desk will check the claim code against the found item log before handing it over.'
    },
    code: 'RU-' + Math.random().toString(36).slice(2, 7).toUpperCase(),
    history: [{ status: 'ready_for_pickup', at: store.now() }],
    createdAt: store.now()
  };
  state.claims.unshift(claim);
  match.status = 'verified';
  log('Recovery Agent', 'Pickup coordinated',
    `claim ${claim.code} created; pickup at ${claim.pickup.location}`, { matchId: match.id });
  const lost = store.findItem(match.lostId);
  notify(lost.reporter, 'Ownership verified - arrange pickup',
    `Your claim ${claim.code} is ready. Pick up at ${claim.pickup.location}, ${claim.pickup.hours}.`,
    match.id);
  return claim;
}

/* ------------------------------------------------------------------ */
/* Orchestrator - public workflow                                      */
/* ------------------------------------------------------------------ */
function processReport(input) {
  const report = intakeAgent(input);
  const item = {
    id: store.nextId(report.type === 'lost' ? 'l' : 'f'),
    type: report.type,
    title: report.title,
    description: report.description,
    category: report.category,
    location: report.location,
    occurredAt: report.occurredAt || store.now(),
    reportedAt: store.now(),
    reporter: report.reporter,
    hidden: report.hidden || null,
    image: report.image || null,
    status: 'open'
  };
  store.get().items.push(item);
  visionAgent(item);
  const matches = matchingAgent(item);
  for (const m of matches) notificationAgent(m);
  return { item: store.publicItem(item), matches: matches.map(store.publicMatch) };
}

async function verifyMatch(matchId, answers) {
  const match = store.findMatch(matchId);
  if (!match) return { error: 'Match not found' };
  if (match.status !== 'pending_verification') return { error: 'This match is not awaiting verification' };

  const result = await verificationAgent(match, answers);
  match.verification = {
    score: result.score,
    details: result.details,
    semantic: result.semantic,
    attempts: (match.verification ? match.verification.attempts : 0) + 1,
    passed: result.passed,
    at: store.now()
  };

  if (result.passed) {
    log('Verification Agent', 'Ownership confirmed',
      `answers matched with ${Math.round(result.score * 100)}% similarity${result.semantic ? ' (Gemini semantic grading)' : ''}`, { matchId });
    const claim = recoveryAgent(match);
    return { passed: true, verification: match.verification, claim };
  }

  log('Verification Agent', 'Ownership not confirmed',
    `answers only ${Math.round(result.score * 100)}% similar${result.semantic ? ' (Gemini semantic grading)' : ''}; the reporter can try again`, { matchId });
  return { passed: false, verification: match.verification };
}

function confirmPickup(matchId) {
  const match = store.findMatch(matchId);
  const claim = store.get().claims.find((c) => c.matchId === matchId && c.status === 'ready_for_pickup');
  if (!match || !claim) return { error: 'No active claim for this match' };
  claim.status = 'returned';
  claim.history.push({ status: 'returned', at: store.now() });
  match.status = 'returned';
  const lost = store.findItem(match.lostId);
  const found = store.findItem(match.foundId);
  if (lost) lost.status = 'returned';
  if (found) found.status = 'returned';
  log('Recovery Agent', 'Item returned',
    `"${lost ? lost.title : 'item'}" handed back to its owner; case closed`, { matchId });
  notify(lost.reporter, 'Item recovered',
    `"${lost.title}" has been returned to you. Thanks for using Reunit!`, matchId);
  return { claim };
}

function rejectMatch(matchId) {
  const match = store.findMatch(matchId);
  if (!match) return { error: 'Match not found' };
  match.status = 'rejected';
  log('Verification Agent', 'Match dismissed', 'the reporter said this is not their item', { matchId });
  return { match: store.publicMatch(match) };
}

function markNotificationsRead() {
  for (const n of store.get().notifications) n.read = true;
  return { ok: true };
}

/** Runs the pipeline over the seed reports so the dashboard starts populated. */
function bootstrap() {
  const state = store.get();
  const losts = state.items.filter((i) => i.type === 'lost' && i.seed);
  for (const lost of losts) {
    matchingAgent(lost);
  }
  for (const m of state.matches) notificationAgent(m);
  log('Orchestrator', 'Demo data ready',
    `${state.items.length} reports loaded, ${state.matches.length} potential matches opened`);
}

function reset() {
  store.reset();
  bootstrap();
}

function llmStatus() {
  return { semanticGrading: llm.enabled(), model: llm.MODEL };
}

module.exports = { processReport, verifyMatch, confirmPickup, rejectMatch, markNotificationsRead, bootstrap, reset, llmStatus };
