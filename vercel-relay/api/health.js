'use strict';

const { sendJson, handlePreflight } = require('./_auth');

module.exports = (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'GET') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET.' } });
  }
  // Minimal liveness probe ONLY: zero project metadata, zero auth/config details
  return sendJson(req, res, 200, {
    ok: true,
    service: 'musemotion-vercel-relay',
    version: '1.0.0'
  });
};
