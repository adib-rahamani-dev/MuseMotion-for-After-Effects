'use strict';

const { authenticateRequest, sendJson, handlePreflight, readSafeBody } = require('./_auth');
const { approveCommand, cancelOrRejectCommand } = require('./_store');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'POST') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } });
  }

  const parsed = await readSafeBody(req);
  if (!parsed.ok) {
    return sendJson(req, res, parsed.statusCode || 400, { error: { code: 'INVALID_BODY', message: parsed.error } });
  }
  const body = parsed.value;
  const action = String(body.action || '').trim().toLowerCase();
  const id = String(body.id || '').trim();

  if (!id || !['approve', 'reject', 'cancel'].includes(action)) {
    return sendJson(req, res, 400, {
      error: { code: 'INVALID_REQUEST', message: 'Provide "id" and action ("approve", "reject", or "cancel").' }
    });
  }

  const isApproveOrReject = action === 'approve' || action === 'reject';
  const ctx = await authenticateRequest(req, res, {
    requiredScopes: isApproveOrReject ? ['destructive:approve'] : [],
    requireApprover: isApproveOrReject,
    rateBucket: 'approvals',
    ipLimit: 60,
    identityLimit: 40
  });
  if (!ctx) return;

  try {
    if (action === 'approve') {
      const expectedHash = typeof body.payloadHash === 'string' ? body.payloadHash.trim() : '';
      if (!expectedHash) {
        return sendJson(req, res, 400, {
          error: { code: 'PAYLOAD_HASH_REQUIRED', message: 'Approval must include exact "payloadHash" bound to the reviewed parameters.' }
        });
      }
      const result = await approveCommand(ctx.redis, {
        id,
        expectedPayloadHash: expectedHash,
        approver: ctx.identity
      });
      if (!result.ok) {
        return sendJson(req, res, result.statusCode || 400, { error: { code: result.code, message: result.message } });
      }
      return sendJson(req, res, 200, { ok: true, command: result.command });
    }

    const result = await cancelOrRejectCommand(ctx.redis, {
      id,
      actor: ctx.identity,
      reject: action === 'reject',
      reason: body.reason || (action === 'reject' ? 'Rejected by approver.' : 'Cancelled.')
    });
    if (!result.ok) {
      return sendJson(req, res, result.statusCode || 400, { error: { code: result.code, message: result.message } });
    }
    return sendJson(req, res, 200, { ok: true, command: result.command });
  } catch (err) {
    return sendJson(req, res, err.statusCode || 500, {
      error: { code: err.code || 'INTERNAL_ERROR', message: 'Approval action failed.' }
    });
  }
};
