/**
 * Optional Gemini integration for semantic answer grading.
 * Enabled only when GEMINI_API_KEY is set in the environment.
 * No dependencies: uses the built-in fetch, with a hard timeout.
 * On any failure the caller falls back to the deterministic grader.
 */
'use strict';

// Accept several common env var spellings for the same Google key.
const KEY =
  process.env.GOOGLE_API_KEY ||
  process.env.google_api_key ||
  process.env.GEMINI_API_KEY ||
  '';
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';

function enabled() {
  return Boolean(KEY);
}

async function generate(prompt, { timeoutMs = 8000, maxTokens = 200 } = {}) {
  if (!KEY) return null;
  try {
    const res = await fetch(`${ENDPOINT}${MODEL}:generateContent?key=${encodeURIComponent(KEY)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, maxOutputTokens: maxTokens }
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    return parts.map((p) => p.text || '').join('').trim();
  } catch (_) {
    return null;
  }
}

/**
 * Semantically compares an owner's answer with the finder's private detail.
 * Returns a similarity in [0, 1], or null when Gemini is unavailable.
 */
async function gradeAnswer({ question, expected, answer }) {
  if (!KEY || !answer || !answer.trim()) return null;
  const prompt = [
    'You are the verification agent of a campus lost & found. The finder recorded a private detail about a found item.',
    'The person claiming the item answered a question. Rate how well the answer matches the recorded detail.',
    'Rules: synonyms and paraphrases count as matching; a different object, color, or unrelated content scores near 0.',
    'Reply with ONLY a number from 0 to 100.',
    '',
    'Question: ' + question,
    'Recorded detail: ' + expected,
    'Claimant answer: ' + answer
  ].join('\n');
  const raw = await generate(prompt, { maxTokens: 64 });
  if (!raw) return null;
  const m = raw.match(/\d{1,3}/);
  if (!m) return null;
  const n = Math.min(100, parseInt(m[0], 10));
  return Math.round((n / 100) * 100) / 100;
}

module.exports = { enabled, gradeAnswer, MODEL };
