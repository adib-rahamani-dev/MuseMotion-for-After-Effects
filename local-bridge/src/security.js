'use strict';

const crypto = require('node:crypto');
const path = require('node:path');

const ACCESS_RANK = {
  read_only: 1,
  safe_edit: 2,
  full_control: 3
};

const BLOCKED_SYSTEM_PREFIXES = [
  'c:\\windows',
  'c:\\program files',
  'c:\\program files (x86)',
  '/system',
  '/etc',
  '/usr',
  '/bin',
  '/sbin',
  '/var/root'
];

function constantTimeTokenMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    // Perform dummy comparison to keep timing uniform
    crypto.timingSafeEqual(b, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function extractTokenFromHeaders(headers = {}) {
  const custom = headers['x-musemotion-token'];
  if (typeof custom === 'string' && custom.trim()) {
    return custom.trim();
  }
  const auth = headers['authorization'];
  if (typeof auth === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (match) return match[1].trim();
  }
  return '';
}

function isAccessAllowed(currentLevel, requiredLevel) {
  const cur = ACCESS_RANK[currentLevel] || 0;
  const req = ACCESS_RANK[requiredLevel] || 99;
  return cur >= req;
}

function validateSafePath(inputPath, allowedRoots = []) {
  if (typeof inputPath !== 'string' || !inputPath.trim()) {
    return { ok: false, reason: 'Path must be a non-empty string.' };
  }
  if (inputPath.includes('\0')) {
    return { ok: false, reason: 'Path contains invalid null byte.' };
  }
  const trimmed = inputPath.trim();
  if (trimmed.startsWith('\\\\') || trimmed.startsWith('//')) {
    return { ok: false, reason: 'UNC network paths are blocked by security policy.' };
  }

  const resolved = path.resolve(trimmed);
  const lowerResolved = resolved.toLowerCase();

  for (const sysPrefix of BLOCKED_SYSTEM_PREFIXES) {
    if (lowerResolved === sysPrefix || lowerResolved.startsWith(sysPrefix + path.sep) || lowerResolved.startsWith(sysPrefix + '/')) {
      return { ok: false, reason: `System directory access is blocked: "${resolved}".` };
    }
  }

  if (allowedRoots && allowedRoots.length > 0) {
    const inAllowed = allowedRoots.some((root) => {
      const resolvedRoot = path.resolve(root);
      const rel = path.relative(resolvedRoot, resolved);
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    });
    if (!inAllowed) {
      return {
        ok: false,
        reason: `Path "${resolved}" is outside configured allowedPaths.`
      };
    }
  }

  return { ok: true, resolvedPath: resolved };
}

function hashPayload(tool, args) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ tool, arguments: args || {} }))
    .digest('hex');
}

module.exports = {
  ACCESS_RANK,
  constantTimeTokenMatch,
  extractTokenFromHeaders,
  isAccessAllowed,
  validateSafePath,
  hashPayload
};
