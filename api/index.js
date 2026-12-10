/**
 * Vercel serverless entrypoint. vercel.json rewrites every /api/* request
 * here, so all endpoints share one warm instance and its in-memory state.
 */
'use strict';

const { handle } = require('../lib/router');

module.exports = async (req, res) => {
  // Vercel's Node runtime parses JSON bodies into req.body.
  await handle(req, res, req.body);
};
