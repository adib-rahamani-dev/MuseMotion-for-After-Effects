'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { validateSafeOutboundUrl } = require('./security');

const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB strict cap
const ALLOWED_AUDIO_MIMES = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a'
};

function normalizeMime(rawMime) {
  const clean = String(rawMime || 'audio/wav').split(';')[0].trim().toLowerCase();
  if (ALLOWED_AUDIO_MIMES[clean]) return { mime: clean, ext: ALLOWED_AUDIO_MIMES[clean] };
  return { mime: 'audio/wav', ext: 'wav' };
}

function resolveVoiceSttConfig(bridgeConfig = {}, env = process.env) {
  const voiceCfg = (bridgeConfig && bridgeConfig.voice && typeof bridgeConfig.voice === 'object')
    ? bridgeConfig.voice
    : {};
  const sttCfg = (voiceCfg.stt && typeof voiceCfg.stt === 'object') ? voiceCfg.stt : {};
  const llmCfg = (bridgeConfig && bridgeConfig.llmFallback && typeof bridgeConfig.llmFallback === 'object')
    ? bridgeConfig.llmFallback
    : {};

  const baseUrl = String(
    sttCfg.baseUrl || env.MUSEMOTION_STT_API_URL || (sttCfg.useLlmCredentials ? llmCfg.baseUrl : '') || ''
  ).trim().replace(/\/+$/, '');
  const apiKey = String(
    sttCfg.apiKey || env.MUSEMOTION_STT_API_KEY || (sttCfg.useLlmCredentials ? llmCfg.apiKey : '') || ''
  ).trim();
  const model = String(sttCfg.model || env.MUSEMOTION_STT_MODEL || 'whisper-1').trim();
  const defaultLanguage = String(sttCfg.language || voiceCfg.language || 'fa').trim().slice(0, 12);
  const localWhisperBin = String(sttCfg.whisperBin || env.MUSEMOTION_WHISPER_BIN || '').trim();
  const timeoutMs = Number.isFinite(Number(sttCfg.timeoutMs))
    ? Math.max(5000, Math.min(Number(sttCfg.timeoutMs), 120000))
    : 45000;

  return {
    apiConfigured: Boolean(baseUrl && apiKey),
    baseUrl,
    apiKey, // NEVER returned in publicStatus or logs
    model,
    defaultLanguage,
    localWhisperBin,
    timeoutMs
  };
}

function detectLocalWhisper(explicitBin) {
  const candidates = explicitBin ? [explicitBin] : ['whisper', 'faster-whisper'];
  return new Promise((resolve) => {
    let idx = 0;
    const tryNext = () => {
      if (idx >= candidates.length) return resolve(null);
      const bin = candidates[idx++];
      execFile(bin, ['--help'], { timeout: 3000, windowsHide: true }, (err) => {
        if (!err) return resolve(bin);
        tryNext();
      });
    };
    tryNext();
  });
}

async function transcribeWithApi(cfg, audioBuf, { mime, ext, language }) {
  const endpoint = cfg.baseUrl.endsWith('/audio/transcriptions')
    ? cfg.baseUrl
    : `${cfg.baseUrl}/audio/transcriptions`;
  const urlCheck = validateSafeOutboundUrl(endpoint, { allowLoopbackHttp: true });
  if (!urlCheck.ok) {
    const err = new Error(`Unsafe STT URL blocked: ${urlCheck.reason}`);
    err.code = 'UNSAFE_STT_URL';
    throw err;
  }

  const form = new FormData();
  form.append('file', new Blob([audioBuf], { type: mime }), `voice.${ext}`);
  form.append('model', cfg.model || 'whisper-1');
  if (language && language !== 'auto') {
    form.append('language', String(language).split('-')[0].slice(0, 8));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  if (timer.unref) timer.unref();
  try {
    const res = await fetch(urlCheck.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body: form,
      signal: controller.signal
    });
    const textBody = await res.text();
    let json = null;
    try { json = JSON.parse(textBody); } catch (_e) {}
    if (!res.ok) {
      const err = new Error(`STT API returned HTTP ${res.status}`);
      err.code = 'STT_API_ERROR';
      throw err;
    }
    const transcript = String((json && json.text) || textBody || '').trim();
    return { text: transcript, engine: 'whisper_api', model: cfg.model };
  } finally {
    clearTimeout(timer);
  }
}

function transcribeWithLocalWhisper(binPath, cfg, audioBuf, { ext, language }) {
  return new Promise((resolve, reject) => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-stt-'));
    const inFile = path.join(workDir, `input_${crypto.randomBytes(4).toString('hex')}.${ext}`);
    const outDir = path.join(workDir, 'out');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(inFile, audioBuf, { mode: 0o600 });

    const args = [
      inFile,
      '--output_format', 'txt',
      '--output_dir', outDir,
      '--fp16', 'False'
    ];
    if (language && language !== 'auto') {
      args.push('--language', String(language).split('-')[0].slice(0, 8));
    }

    const cleanup = () => {
      try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_e) {}
    };

    execFile(binPath, args, { timeout: cfg.timeoutMs, windowsHide: true }, (err) => {
      if (err) {
        cleanup();
        const e = new Error('Local Whisper execution failed.');
        e.code = 'LOCAL_WHISPER_ERROR';
        return reject(e);
      }
      try {
        const files = fs.readdirSync(outDir).filter((f) => f.endsWith('.txt'));
        const txt = files.length > 0 ? fs.readFileSync(path.join(outDir, files[0]), 'utf8').trim() : '';
        cleanup();
        resolve({ text: txt, engine: 'whisper_local', model: binPath });
      } catch (readErr) {
        cleanup();
        reject(readErr);
      }
    });
  });
}

class VoiceSttService {
  constructor({ bridgeConfig = {}, logger = null, transcribeFn = null } = {}) {
    this.cfg = resolveVoiceSttConfig(bridgeConfig);
    this.logger = logger;
    this.transcribeFn = transcribeFn;
    this._localWhisperCache = undefined;
  }

  async publicStatus() {
    if (this._localWhisperCache === undefined && !this.cfg.apiConfigured) {
      this._localWhisperCache = await detectLocalWhisper(this.cfg.localWhisperBin);
    }
    const localBin = this._localWhisperCache || null;
    return {
      apiConfigured: this.cfg.apiConfigured,
      localWhisperAvailable: Boolean(localBin),
      ready: Boolean(this.transcribeFn || this.cfg.apiConfigured || localBin),
      engine: this.transcribeFn
        ? 'custom'
        : (this.cfg.apiConfigured ? 'whisper_api' : (localBin ? 'whisper_local' : 'browser_only')),
      defaultLanguage: this.cfg.defaultLanguage
    };
  }

  async transcribe({ audioBase64, mimeType = 'audio/wav', language = null } = {}) {
    const cleanB64 = String(audioBase64 || '').replace(/^data:audio\/[^;]+;base64,/i, '').trim();
    if (!cleanB64) {
      return { ok: false, code: 'EMPTY_AUDIO', message: 'فایل صوتی خالی است.' };
    }
    let audioBuf;
    try {
      audioBuf = Buffer.from(cleanB64, 'base64');
    } catch (_e) {
      return { ok: false, code: 'INVALID_AUDIO', message: 'دادهٔ صوتی نامعتبر است.' };
    }
    if (!audioBuf.length) {
      return { ok: false, code: 'EMPTY_AUDIO', message: 'دادهٔ صوتی خالی است.' };
    }
    if (audioBuf.length > MAX_AUDIO_BYTES) {
      return { ok: false, code: 'AUDIO_TOO_LARGE', message: 'حجم صدا بیش از حد مجاز (۱۰ مگابایت) است.' };
    }

    const { mime, ext } = normalizeMime(mimeType);
    const lang = language ? String(language).slice(0, 12) : this.cfg.defaultLanguage;

    if (typeof this.transcribeFn === 'function') {
      const out = await this.transcribeFn({ audioBuffer: audioBuf, mimeType: mime, ext, language: lang });
      return { ok: true, text: String(out.text || '').trim(), engine: out.engine || 'custom', language: lang };
    }

    if (this.cfg.apiConfigured) {
      try {
        const out = await transcribeWithApi(this.cfg, audioBuf, { mime, ext, language: lang });
        if (this.logger) this.logger.info('voice_transcribed', { engine: out.engine, bytes: audioBuf.length, lang });
        return { ok: true, ...out, language: lang };
      } catch (err) {
        if (this.logger) this.logger.warn('voice_transcribe_api_failed', { code: err.code || 'STT_ERROR' });
        return { ok: false, code: err.code || 'STT_API_ERROR', message: 'تبدیل صدا به متن با سرویس API ناموفق بود.' };
      }
    }

    if (this._localWhisperCache === undefined) {
      this._localWhisperCache = await detectLocalWhisper(this.cfg.localWhisperBin);
    }
    if (this._localWhisperCache) {
      try {
        const out = await transcribeWithLocalWhisper(this._localWhisperCache, this.cfg, audioBuf, { ext, language: lang });
        if (this.logger) this.logger.info('voice_transcribed', { engine: out.engine, bytes: audioBuf.length, lang });
        return { ok: true, ...out, language: lang };
      } catch (err) {
        if (this.logger) this.logger.warn('voice_transcribe_local_failed', { code: err.code || 'STT_ERROR' });
        return { ok: false, code: err.code || 'LOCAL_WHISPER_ERROR', message: 'اجرای Whisper محلی ناموفق بود.' };
      }
    }

    return {
      ok: false,
      code: 'STT_NOT_CONFIGURED',
      message: 'موتور تبدیل صدا به متن روی Bridge تنظیم نشده است. می‌توانید در ~/.musemotion/config.json بخش voice.stt را تنظیم کنید یا اسکریپت node scripts/setup-whisper.js --install را اجرا کنید.'
    };
  }

  async synthesizeSpeech({ text, voice = null } = {}) {
    const cleanText = String(text || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`([^`]+)`/g, '$1')
      .trim()
      .slice(0, 1200);
    if (!cleanText) return { ok: false, code: 'EMPTY_TEXT', message: 'متن خالی است.' };
    if (!this.cfg.apiConfigured) {
      return { ok: false, code: 'TTS_NOT_CONFIGURED', message: 'سرویس TTS روی Bridge تنظیم نشده است؛ از صدای مرورگر استفاده می‌شود.' };
    }
    const endpoint = this.cfg.baseUrl.endsWith('/audio/speech')
      ? this.cfg.baseUrl
      : `${this.cfg.baseUrl}/audio/speech`;
    const urlCheck = validateSafeOutboundUrl(endpoint, { allowLoopbackHttp: true });
    if (!urlCheck.ok) {
      return { ok: false, code: 'UNSAFE_TTS_URL', message: 'آدرس TTS مجاز نیست.' };
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);
      if (timer.unref) timer.unref();
      try {
        const res = await fetch(urlCheck.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.cfg.apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: 'tts-1',
            input: cleanText,
            voice: voice || 'alloy',
            response_format: 'mp3'
          }),
          signal: controller.signal
        });
        if (!res.ok) {
          return { ok: false, code: 'TTS_API_ERROR', message: `خطای سرویس TTS (${res.status}).` };
        }
        const buf = Buffer.from(await res.arrayBuffer());
        return { ok: true, audioBase64: buf.toString('base64'), mimeType: 'audio/mpeg', engine: 'neural_api' };
      } finally {
        clearTimeout(timer);
      }
    } catch (_e) {
      return { ok: false, code: 'TTS_ERROR', message: 'تولید صوت پاسخ ناموفق بود.' };
    }
  }
}

module.exports = {
  VoiceSttService,
  resolveVoiceSttConfig,
  MAX_AUDIO_BYTES
};
