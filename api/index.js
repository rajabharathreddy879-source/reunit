/**
 * Vercel serverless entrypoint. vercel.json rewrites every /api/* request
 * here, so all endpoints share one warm instance and its in-memory state.
 */
'use strict';

module.exports = async (req, res) => {
  try {
    // Imported lazily so a module-load failure is reported as JSON instead of
    // an opaque FUNCTION_INVOCATION_FAILED.
    const { handle } = require('../lib/router');
    // Vercel's Node runtime parses JSON bodies into req.body.
    await handle(req, res, req.body);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({
      error: 'function_crash',
      message: String(err && err.message || err),
      stack: String(err && err.stack || '').split('\n').slice(0, 12)
    }));
  }
};
