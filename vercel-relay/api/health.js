'use strict';

const { sendJson } = require('./_store');

module.exports = (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  return sendJson(res, 200, { ok: true, service: 'musemotion-vercel-relay', version: '0.1.0' });
};
