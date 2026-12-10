/**
 * Reunit API router. One handler serves every /api route, shared by the
 * local dev server (server.js) and the Vercel serverless function (api/index.js).
 */
'use strict';

const store = require('./store');
const agents = require('./agents');

let booted = false;
function ensureBooted() {
  if (!booted) {
    agents.bootstrap();
    booted = true;
  }
}

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

function badRequest(res, message) {
  sendJSON(res, 400, { error: message });
}

const MAX_IMAGE_CHARS = 300000;

function validFingerprint(fp) {
  return (
    fp &&
    typeof fp.ahash === 'string' && fp.ahash.length <= 32 &&
    typeof fp.dhash === 'string' && fp.dhash.length <= 32 &&
    Array.isArray(fp.colors) && fp.colors.length === 64 &&
    fp.colors.every((n) => typeof n === 'number' && isFinite(n)) &&
    Array.isArray(fp.dominant)
  );
}

function validateReport(body) {
  if (!body || typeof body !== 'object') return 'Invalid JSON body';
  if (!['lost', 'found'].includes(body.type)) return 'type must be "lost" or "found"';
  for (const field of ['title', 'description', 'location']) {
    if (!body[field] || typeof body[field] !== 'string' || body[field].length > 600) return `${field} is required (max 600 chars)`;
  }
  if (!body.reporter || typeof body.reporter.name !== 'string' || typeof body.reporter.email !== 'string') {
    return 'reporter name and email are required';
  }
  if (body.image && body.image.dataUrl && String(body.image.dataUrl).length > MAX_IMAGE_CHARS) {
    return 'image is too large (compress to under ~300KB)';
  }
  if (body.image && body.image.fingerprint && !validFingerprint(body.image.fingerprint)) {
    return 'invalid image fingerprint';
  }
  if (body.hidden && typeof body.hidden === 'object') {
    for (const v of Object.values(body.hidden)) {
      if (typeof v === 'string' && v.length > 300) return 'hidden detail too long (max 300 chars)';
    }
  }
  return null;
}

function sanitizeReport(body) {
  const out = {
    type: body.type,
    title: body.title.trim(),
    description: body.description.trim(),
    category: typeof body.category === 'string' ? body.category : 'auto',
    location: body.location.trim(),
    occurredAt: body.occurredAt && !isNaN(Date.parse(body.occurredAt)) ? new Date(body.occurredAt).toISOString() : null,
    reporter: { name: body.reporter.name.trim(), email: body.reporter.email.trim() }
  };
  if (body.image && body.image.fingerprint) {
    out.image = {
      dataUrl: typeof body.image.dataUrl === 'string' ? body.image.dataUrl : null,
      fingerprint: {
        ahash: body.image.fingerprint.ahash,
        dhash: body.image.fingerprint.dhash,
        colors: body.image.fingerprint.colors,
        dominant: (body.image.fingerprint.dominant || []).slice(0, 5).map(String)
      }
    };
  }
  if (body.type === 'found' && body.hidden && typeof body.hidden === 'object') {
    out.hidden = {};
    for (const key of ['color', 'marks', 'contents']) {
      if (typeof body.hidden[key] === 'string' && body.hidden[key].trim()) out.hidden[key] = body.hidden[key].trim();
    }
  }
  return out;
}

async function handle(req, res, body) {
  ensureBooted();
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = (req.method || 'GET').toUpperCase();

  try {
    if (path === '/api/state' && method === 'GET') {
      return sendJSON(res, 200, { ...store.snapshot(), ai: agents.llmStatus() });
    }

    if (path === '/api/reports' && method === 'POST') {
      const error = validateReport(body);
      if (error) return badRequest(res, error);
      const result = agents.processReport(sanitizeReport(body));
      return sendJSON(res, 201, result);
    }

    const matchRoute = path.match(/^\/api\/matches\/([\w-]+)\/(verify|confirm|reject)$/);
    if (matchRoute && method === 'POST') {
      const [, matchId, action] = matchRoute;
      if (action === 'verify') {
        if (!body || !Array.isArray(body.answers)) return badRequest(res, 'answers array is required');
        const result = await agents.verifyMatch(matchId, body.answers);
        return sendJSON(res, result.error ? 400 : 200, result);
      }
      if (action === 'confirm') {
        const result = agents.confirmPickup(matchId);
        return sendJSON(res, result.error ? 400 : 200, result);
      }
      if (action === 'reject') {
        const result = agents.rejectMatch(matchId);
        return sendJSON(res, result.error ? 400 : 200, result);
      }
    }

    if (path === '/api/notifications/read' && method === 'POST') {
      return sendJSON(res, 200, agents.markNotificationsRead());
    }

    if (path === '/api/reset' && method === 'POST') {
      agents.reset();
      return sendJSON(res, 200, store.snapshot());
    }

    return sendJSON(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error(err);
    return sendJSON(res, 500, { error: 'Internal error: ' + err.message });
  }
}

module.exports = { handle };
