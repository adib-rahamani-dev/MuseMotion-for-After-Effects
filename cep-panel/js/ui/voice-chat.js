/*
 * MuseMotion Voice Chat & Dictation Engine
 * Multi-tier voice input designed specifically for Adobe CEP + modern browsers:
 *  - Tier 1: Live Web Speech API dictation (webkitSpeechRecognition / SpeechRecognition)
 *  - Tier 2: Real mic recording (MediaRecorder or 16kHz PCM WAV fallback) -> Bridge /api/voice/transcribe
 *  - Live audio level analyser for animated waveform + Chow Chow avatar ring
 *  - Optional TTS reply playback via Web Speech Synthesis
 */
(function (global) {
  'use strict';

  function encodeWav16kMono(float32Chunks, sourceSampleRate) {
    var totalLen = 0;
    var i, j;
    for (i = 0; i < float32Chunks.length; i++) totalLen += float32Chunks[i].length;
    var merged = new Float32Array(totalLen);
    var offset = 0;
    for (i = 0; i < float32Chunks.length; i++) {
      merged.set(float32Chunks[i], offset);
      offset += float32Chunks[i].length;
    }

    var targetRate = 16000;
    var ratio = sourceSampleRate / targetRate;
    var outLen = Math.max(1, Math.round(merged.length / ratio));
    var buf = new ArrayBuffer(44 + outLen * 2);
    var view = new DataView(buf);

    function writeStr(pos, str) {
      for (var k = 0; k < str.length; k++) view.setUint8(pos + k, str.charCodeAt(k));
    }

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + outLen * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM
    view.setUint16(20, 1, true);  // linear PCM
    view.setUint16(22, 1, true);  // mono
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, outLen * 2, true);

    for (j = 0; j < outLen; j++) {
      var srcIdx = Math.min(merged.length - 1, Math.floor(j * ratio));
      var sample = Math.max(-1, Math.min(1, merged[srcIdx]));
      view.setInt16(44 + j * 2, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
    }

    return new Blob([buf], { type: 'audio/wav' });
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onloadend = function () {
        var res = String(reader.result || '');
        var idx = res.indexOf(',');
        resolve(idx !== -1 ? res.slice(idx + 1) : res);
      };
      reader.onerror = function () { reject(new Error('Audio encoding failed.')); };
      reader.readAsDataURL(blob);
    });
  }

  function createVoiceChat(opts) {
    opts = opts || {};
    var onInterim = opts.onInterim || function () {};
    var onFinal = opts.onFinal || function () {};
    var onStateChange = opts.onStateChange || function () {};
    var onLevel = opts.onLevel || function () {};
    var onError = opts.onError || function () {};
    var onTimer = opts.onTimer || function () {};
    var transcribeAudio = opts.transcribeAudio || null;
    var synthesizeSpeech = opts.synthesizeSpeech || null;
    var getLang = opts.getLang || function () { return 'fa-IR'; };
    var getVadEnabled = opts.getVadEnabled || function () { return true; };

    var recording = false;
    var transcribing = false;
    var cancelled = false;
    var startedAt = 0;
    var timerHandle = null;
    var levelRaf = null;
    var vadSpoke = false;
    var vadSilenceStart = 0;
    var currentAudioEl = null;

    var mediaStream = null;
    var audioCtx = null;
    var analyser = null;
    var mediaRecorder = null;
    var recordedChunks = [];
    var pcmProcessor = null;
    var pcmChunks = [];
    var recognition = null;
    var srTranscript = '';
    var srInterim = '';
    var srErrored = false;

    function emitState(st, meta) {
      try { onStateChange(st, meta || {}); } catch (_e) {}
    }

    function stopTimers() {
      if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
      if (levelRaf) { cancelAnimationFrame(levelRaf); levelRaf = null; }
      onLevel(0);
    }

    function cleanupAudio() {
      stopTimers();
      if (pcmProcessor) {
        try { pcmProcessor.disconnect(); } catch (_e) {}
        pcmProcessor = null;
      }
      if (mediaStream) {
        try {
          var tracks = mediaStream.getTracks();
          for (var i = 0; i < tracks.length; i++) tracks[i].stop();
        } catch (_e) {}
        mediaStream = null;
      }
      if (audioCtx) {
        try { audioCtx.close(); } catch (_e) {}
        audioCtx = null;
      }
      analyser = null;
    }

    function startLevelLoop() {
      if (!analyser) return;
      var bins = new Uint8Array(analyser.frequencyBinCount);
      function tick() {
        if (!recording || !analyser) return;
        analyser.getByteFrequencyData(bins);
        var sum = 0;
        var count = Math.min(bins.length, 32);
        for (var i = 0; i < count; i++) sum += bins[i];
        var level = Math.min(1, (sum / (count * 255)) * 1.9);
        onLevel(level);
        // Voice Activity Detection (VAD): auto-stop after ~1.6s of silence once speech started
        if (getVadEnabled()) {
          var elapsed = Date.now() - startedAt;
          if (level > 0.14) {
            vadSpoke = true;
            vadSilenceStart = 0;
          } else if (vadSpoke && elapsed > 1200) {
            if (!vadSilenceStart) vadSilenceStart = Date.now();
            else if (Date.now() - vadSilenceStart > 1600) {
              stopAndFinalize();
              return;
            }
          }
        }
        levelRaf = requestAnimationFrame(tick);
      }
      levelRaf = requestAnimationFrame(tick);
    }

    function startSpeechRecognition(lang) {
      var SR = global.SpeechRecognition || global.webkitSpeechRecognition;
      if (!SR) return false;
      try {
        srTranscript = '';
        srInterim = '';
        srErrored = false;
        recognition = new SR();
        recognition.lang = lang || 'fa-IR';
        recognition.interimResults = true;
        recognition.continuous = true;

        recognition.onresult = function (ev) {
          var fin = '';
          var inter = '';
          for (var i = 0; i < ev.results.length; i++) {
            var res = ev.results[i];
            if (res.isFinal) fin += res[0].transcript + ' ';
            else inter += res[0].transcript;
          }
          srTranscript = fin.trim();
          srInterim = inter.trim();
          var combined = (srTranscript + (srInterim ? ' ' + srInterim : '')).trim();
          if (combined) onInterim(combined);
        };

        recognition.onerror = function (ev) {
          var code = ev && ev.error ? ev.error : 'unknown';
          if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'network' || code === 'aborted') {
            srErrored = true;
          }
        };

        recognition.start();
        return true;
      } catch (_e) {
        recognition = null;
        srErrored = true;
        return false;
      }
    }

    async function start() {
      if (recording || transcribing) return false;
      cancelled = false;
      recordedChunks = [];
      pcmChunks = [];
      srTranscript = '';
      srInterim = '';
      srErrored = false;
      vadSpoke = false;
      vadSilenceStart = 0;

      var lang = getLang() || 'fa-IR';

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        // Fallback: try Web Speech API alone if available
        if (startSpeechRecognition(lang)) {
          recording = true;
          startedAt = Date.now();
          emitState('recording', { engine: 'browser_speech' });
          timerHandle = setInterval(function () {
            onTimer(Math.floor((Date.now() - startedAt) / 1000));
          }, 250);
          return true;
        }
        onError('دسترسی به میکروفون در این محیط فعال نیست. پنل را در After Effects یک بار ببندید و دوباره باز کنید.');
        return false;
      }

      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (permErr) {
        var msg = 'اجازهٔ دسترسی به میکروفون داده نشد یا میکروفونی پیدا نشد.';
        if (permErr && permErr.name === 'NotFoundError') msg = 'هیچ میکروفونی روی سیستم پیدا نشد.';
        onError(msg);
        return false;
      }

      // Start Web Audio analyser (and PCM fallback buffer)
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (AudioCtx) {
        try {
          audioCtx = new AudioCtx();
          var source = audioCtx.createMediaStreamSource(mediaStream);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 128;
          source.connect(analyser);

          // Lightweight PCM capture only when MediaRecorder isn't available
          if (typeof global.MediaRecorder !== 'function' && typeof audioCtx.createScriptProcessor === 'function') {
            pcmProcessor = audioCtx.createScriptProcessor(4096, 1, 1);
            pcmProcessor.onaudioprocess = function (e) {
              if (!recording) return;
              pcmChunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
            };
            source.connect(pcmProcessor);
            pcmProcessor.connect(audioCtx.destination);
          }
        } catch (_ae) {}
      }

      // Start MediaRecorder for reliable Bridge STT fallback
      if (typeof global.MediaRecorder === 'function') {
        try {
          var mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg'];
          var chosenMime = '';
          for (var mi = 0; mi < mimeCandidates.length; mi++) {
            if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mimeCandidates[mi])) {
              chosenMime = mimeCandidates[mi];
              break;
            }
          }
          mediaRecorder = chosenMime
            ? new MediaRecorder(mediaStream, { mimeType: chosenMime })
            : new MediaRecorder(mediaStream);
          mediaRecorder.ondataavailable = function (ev) {
            if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
          };
          mediaRecorder.start(250);
        } catch (_mrErr) {
          mediaRecorder = null;
        }
      }

      // Run browser live SpeechRecognition in parallel for instant live typing!
      var srStarted = startSpeechRecognition(lang);

      recording = true;
      startedAt = Date.now();
      emitState('recording', { engine: srStarted ? 'browser_speech+bridge' : 'bridge_stt' });
      onTimer(0);
      timerHandle = setInterval(function () {
        onTimer(Math.floor((Date.now() - startedAt) / 1000));
      }, 250);
      startLevelLoop();
      return true;
    }

    async function stopAndFinalize() {
      if (!recording) return null;
      recording = false;
      var durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      var liveText = (srTranscript + (srInterim ? ' ' + srInterim : '')).trim();

      if (recognition) {
        try { recognition.stop(); } catch (_e) {}
        recognition = null;
      }

      var audioBlob = null;
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        await new Promise(function (resolve) {
          var done = false;
          var finish = function () { if (!done) { done = true; resolve(); } };
          mediaRecorder.onstop = finish;
          setTimeout(finish, 600);
          try { mediaRecorder.stop(); } catch (_e) { finish(); }
        });
      }
      mediaRecorder = null;

      if (recordedChunks.length > 0) {
        var mime = (recordedChunks[0] && recordedChunks[0].type) ? recordedChunks[0].type.split(';')[0] : 'audio/webm';
        audioBlob = new Blob(recordedChunks, { type: mime });
      } else if (pcmChunks.length > 0 && audioCtx) {
        audioBlob = encodeWav16kMono(pcmChunks, audioCtx.sampleRate || 44100);
      }

      cleanupAudio();

      if (cancelled) {
        emitState('idle');
        return null;
      }

      // If browser SpeechRecognition already gave us a clean transcript, use it immediately!
      if (liveText && !srErrored) {
        emitState('idle');
        onFinal(liveText, { isVoice: true, durationSec: durationSec, engine: 'browser_speech' });
        return { text: liveText, durationSec: durationSec, engine: 'browser_speech' };
      }

      // Otherwise fall back to Local Bridge STT (/api/voice/transcribe)
      if (audioBlob && typeof transcribeAudio === 'function') {
        transcribing = true;
        emitState('transcribing', { durationSec: durationSec });
        try {
          var b64 = await blobToBase64(audioBlob);
          var res = await transcribeAudio({
            audioBase64: b64,
            mimeType: audioBlob.type || 'audio/wav',
            language: getLang() || 'fa-IR'
          });
          transcribing = false;
          if (res && res.ok && res.text) {
            emitState('idle');
            onFinal(res.text, { isVoice: true, durationSec: durationSec, engine: res.engine || 'bridge_stt' });
            return { text: res.text, durationSec: durationSec, engine: res.engine || 'bridge_stt' };
          }
          var errMsg = (res && res.error && res.error.message)
            ? res.error.message
            : 'متنی از صدا تشخیص داده نشد. اگر در CEP هستید، بخش voice.stt یا Whisper محلی را در Bridge تنظیم کنید.';
          emitState('idle');
          onError(errMsg);
          return null;
        } catch (err) {
          transcribing = false;
          emitState('idle');
          onError('خطا در تبدیل صدا به متن: ' + (err && err.message ? err.message : 'نامشخص'));
          return null;
        }
      }

      emitState('idle');
      onError('صدایی تشخیص داده نشد یا موتور STT روی Bridge تنظیم نشده است.');
      return null;
    }

    function cancel() {
      cancelled = true;
      recording = false;
      if (recognition) {
        try { recognition.abort(); } catch (_e) {}
        recognition = null;
      }
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        try { mediaRecorder.stop(); } catch (_e) {}
      }
      mediaRecorder = null;
      cleanupAudio();
      emitState('idle');
    }

    function stopSpeaking() {
      if (currentAudioEl) {
        try { currentAudioEl.pause(); currentAudioEl.currentTime = 0; } catch (_e) {}
        currentAudioEl = null;
      }
      try {
        if (global.speechSynthesis && global.speechSynthesis.speaking) {
          global.speechSynthesis.cancel();
        }
      } catch (_e) {}
    }

    async function speakText(text, langOverride, callbacks) {
      callbacks = callbacks || {};
      var clean = String(text || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/[*_#>]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 600);
      if (!clean) {
        if (callbacks.onEnd) callbacks.onEnd();
        return false;
      }
      stopSpeaking();

      // Prefer neural TTS via Bridge when configured
      if (typeof synthesizeSpeech === 'function') {
        try {
          var ttsRes = await synthesizeSpeech({ text: clean });
          if (ttsRes && ttsRes.ok && ttsRes.audioBase64) {
            var audio = new Audio('data:' + (ttsRes.mimeType || 'audio/mpeg') + ';base64,' + ttsRes.audioBase64);
            currentAudioEl = audio;
            audio.onplay = function () { if (callbacks.onStart) callbacks.onStart(); };
            audio.onended = function () { currentAudioEl = null; if (callbacks.onEnd) callbacks.onEnd(); };
            audio.onerror = function () { currentAudioEl = null; if (callbacks.onEnd) callbacks.onEnd(); };
            await audio.play();
            return true;
          }
        } catch (_ttsErr) {}
      }

      if (!global.speechSynthesis || typeof global.SpeechSynthesisUtterance !== 'function') {
        if (callbacks.onEnd) callbacks.onEnd();
        return false;
      }
      try {
        var utter = new global.SpeechSynthesisUtterance(clean);
        var targetLang = langOverride || (/[آ-ی]/.test(clean) ? 'fa-IR' : 'en-US');
        utter.lang = targetLang;
        utter.rate = 1.02;
        var voices = global.speechSynthesis.getVoices ? global.speechSynthesis.getVoices() : [];
        var prefix = targetLang.split('-')[0].toLowerCase();
        for (var i = 0; i < voices.length; i++) {
          if (voices[i].lang && voices[i].lang.toLowerCase().indexOf(prefix) === 0) {
            utter.voice = voices[i];
            break;
          }
        }
        utter.onstart = function () { if (callbacks.onStart) callbacks.onStart(); };
        utter.onend = function () { if (callbacks.onEnd) callbacks.onEnd(); };
        utter.onerror = function () { if (callbacks.onEnd) callbacks.onEnd(); };
        global.speechSynthesis.speak(utter);
        return true;
      } catch (_e) {
        if (callbacks.onEnd) callbacks.onEnd();
        return false;
      }
    }

    return {
      start: start,
      stopAndFinalize: stopAndFinalize,
      cancel: cancel,
      speakText: speakText,
      stopSpeaking: stopSpeaking,
      isRecording: function () { return recording; },
      isTranscribing: function () { return transcribing; }
    };
  }

  global.MuseUIVoiceChat = { create: createVoiceChat };
})(window);
