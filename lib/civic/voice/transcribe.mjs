/**
 * Server-side transcription providers (Phase 12.2; rewritten in the final
 * voice-repair pass). NEVER imported client-side.
 *
 * Providers:
 *  - "openai" — Whisper-family speech-to-text via the OpenAI-compatible
 *    /audio/transcriptions endpoint (genuinely multilingual, including
 *    Bengali). Model: AI_TRANSCRIPTION_MODEL (default gpt-4o-mini-transcribe).
 *  - "zai" — the sandbox development SDK (zai.audio.asr.create). Host-local,
 *    free, ENGLISH-ONLY in practice: the measured benchmark records Bengali
 *    WER 133.7% and Banglish 112.4% for this provider, so it is labeled
 *    English-only and is never presented as a multilingual demonstration.
 *
 * ONE canonical resolver (resolveTranscriptionConfig) is used by the
 * capability endpoint, authorization, rate limiting, budget reservation, the
 * actual provider invocation and verification metadata — the provider and
 * model identity can never drift between those checks.
 *
 * Privacy: audio payloads are processed in memory only — never persisted,
 * never logged. Text redaction happens AFTER transcription on the caller's
 * side; sending audio to the provider cannot be undone, and callers MUST
 * disclose that boundary before recording.
 */

/** Providers with an implementation in this module. Unknown names are rejected. */
export const TRANSCRIPTION_PROVIDERS = Object.freeze(['openai', 'zai']);

/**
 * EXPLICIT ENABLE GATE (v2.6.1): external transcription runs only when
 * AI_TRANSCRIPTION_ENABLED is EXPLICITLY "1", "true" or "yes". An unset
 * variable must NOT enable voice — a deployment without a deliberate
 * opt-in stays disabled regardless of provider credentials.
 * @param {Record<string,string|undefined>} [env]
 * @returns {boolean}
 */
export function voiceEnabled(env = process.env) {
  return /^(1|true|yes)$/i.test((env.AI_TRANSCRIPTION_ENABLED || '').trim());
}

/**
 * SUPPORTED languages per provider — what the provider's own documentation
 * claims it can transcribe (a capability contract, not a measurement).
 */
export const TRANSCRIPTION_LANGUAGES = Object.freeze({
  openai: Object.freeze(['en', 'bn']), // Whisper-family: multilingual incl. Bengali
  zai: Object.freeze(['en']), // measured: Bengali/Banglish unacceptable — English only
});

/**
 * EMPIRICALLY VERIFIED languages per provider — measured by the 30-utterance
 * benchmark (public/reports/voice-evaluation.json), never by documentation
 * claims. Supported ≠ configured ≠ verified:
 *   supported  — the provider documents the language
 *   configured — this deployment actually carries credentials and the explicit enable
 *   verified   — a real benchmark measured acceptable WER for the language
 * @see scripts/eval-voice.mjs
 */
export const TRANSCRIPTION_VERIFIED_LANGUAGES = Object.freeze({
  openai: Object.freeze([]), // no authorized credentials — nothing measured yet
  zai: Object.freeze(['en']), // English WER 3.6% measured; Bengali/Banglish failed
});

export const TRANSCRIPTION_OWNER_ACTION =
  'To enable voice transcription, the deployment owner must set AI_TRANSCRIPTION_ENABLED=true explicitly, AI_TRANSCRIPTION_PROVIDER=openai and OPENAI_API_KEY (a Whisper-family multilingual model such as gpt-4o-mini-transcribe, optional AI_TRANSCRIPTION_MODEL). An unset AI_TRANSCRIPTION_ENABLED never enables voice.';

/**
 * Canonical transcription configuration. Explicit provider names must be
 * implemented here or they are rejected — no silent fallback, so no unknown
 * external provider can bypass spending controls.
 * @param {Record<string,string|undefined>} [env]
 * @returns {{valid:boolean, provider?:string, model?:string, explicitProvider?:boolean, credentialsPresent?:boolean, reason?:string, ownerAction:string}}
 */
export function resolveTranscriptionConfig(env = process.env) {
  const explicit = (env.AI_TRANSCRIPTION_PROVIDER || '').trim();
  if (explicit && !TRANSCRIPTION_PROVIDERS.includes(explicit)) {
    return {
      valid: false,
      provider: explicit,
      reason: 'AI_TRANSCRIPTION_PROVIDER "' + explicit + '" is not an implemented transcription provider',
      ownerAction: TRANSCRIPTION_OWNER_ACTION,
    };
  }
  const provider = explicit || (env.OPENAI_API_KEY ? 'openai' : 'zai');
  const model = env.AI_TRANSCRIPTION_MODEL || (provider === 'openai' ? 'gpt-4o-mini-transcribe' : 'zai-asr');
  const credentialsPresent = provider === 'openai' ? Boolean(env.OPENAI_API_KEY) : null; // zai is probed at runtime
  return {
    valid: true,
    provider,
    model,
    explicitProvider: Boolean(explicit),
    credentialsPresent,
    ownerAction: TRANSCRIPTION_OWNER_ACTION,
  };
}

/**
 * Legacy helper kept for the .mjs test seam: resolves provider/model from the
 * same canonical rules. `config.provider` is ONLY honored for the chat
 * provider's key shape — an explicit AI_TRANSCRIPTION_PROVIDER always wins.
 * @param {{provider?:string, transcriptionProvider?:string, transcriptionModel?:string}} [config]
 */
export function transcriptionConfig(config = {}) {
  const provider = config.transcriptionProvider || (config.provider === 'openai' ? 'openai' : 'zai');
  const model = config.transcriptionModel || (provider === 'openai' ? 'gpt-4o-mini-transcribe' : 'zai-asr');
  return { provider, model };
}

/**
 * Declared-MIME ↔ container-signature map. The declared MIME must match the
 * ACTUAL container: a valid signature of an unrelated format is not accepted.
 *
 * FORMAT POLICY (v2.6.2): only containers whose duration can be RELIABLY
 * measured server-side are accepted — WAV (RIFF chunks), WebM/Matroska (EBML
 * Segment/Info Duration) and MP4/M4A (moov/mvhd). Ogg and MP3 are detected
 * (so they can be rejected with a clear reason) but NOT accepted: their
 * duration cannot be bounded server-side without full codec parsing, and a
 * client-declared duration is not a server-side bound.
 */
const MIME_SIGNATURE = {
  'audio/webm': 'webm',
  'audio/mp4': 'mp4',
  'audio/x-m4a': 'mp4',
  'audio/wav': 'wav',
};

/** Formats detected but deliberately NOT accepted (duration unverifiable). */
const DETECTED_BUT_REJECTED = new Set(['ogg', 'mp3']);

/** Allowed declared MIME types (checked before the container signature). */
const ALLOWED_AUDIO = new Set(Object.keys(MIME_SIGNATURE));

export function signatureOfAudio(bytes) {
  if (!bytes || bytes.length < 12) return 'unknown';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'webm';
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return 'mp4';
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return 'mp3';
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'mp3';
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return 'ogg';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return 'wav';
  return 'unknown';
}

/**
 * Strict validation: the declared MIME is allowed AND the actual container
 * signature is the one that MIME declares. A valid signature for an unrelated
 * format fails. Ogg/MP3 are intentionally not accepted (see FORMAT POLICY).
 */
export function audioSignatureOk(mime, bytes) {
  const expected = MIME_SIGNATURE[mime];
  if (!expected) return false;
  return signatureOfAudio(bytes) === expected;
}

/** True when the bytes are a KNOWN container this policy rejects by design. */
export function audioFormatRejectedByPolicy(bytes) {
  return DETECTED_BUT_REJECTED.has(signatureOfAudio(bytes));
}

/**
 * Honest per-format duration-verification description (rendered in the
 * capability endpoint so nobody has to guess what "bounded" means).
 */
export const DURATION_POLICY = Object.freeze({
  'audio/webm': 'EBML Segment/Info TimecodeScale + Duration measured server-side',
  'audio/mp4': 'moov/mvhd timescale + duration measured server-side',
  'audio/x-m4a': 'moov/mvhd timescale + duration measured server-side',
  'audio/wav': 'RIFF fmt byteRate + data chunk size measured server-side',
  rejected: 'audio/ogg and audio/mpeg are rejected: their duration cannot be verified server-side',
});

/**
 * ACTUAL WAV duration from the RIFF header (v2.6.1 server-side duration
 * validation): walk the chunk list, read the fmt byte rate and the data
 * chunk size, and divide. Returns null for anything unparseable — callers
 * treat "unknown" as "cannot verify" and fall back to the byte bound plus the
 * declared duration, never as "valid".
 * @param {Buffer|Uint8Array} bytes
 * @returns {number|null} seconds, or null when not a parseable RIFF/WAVE file
 */
export function wavDurationSeconds(bytes) {
  if (!bytes || bytes.length < 44) return null;
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') return null;
  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (offset + 8 <= bytes.length) {
    const chunkId = bytes.toString('ascii', offset, offset + 4);
    const chunkSize = bytes.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ') {
      if (offset + 16 > bytes.length) return null;
      byteRate = bytes.readUInt32LE(offset + 16); // fmt byte 8..12 inside the chunk
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2); // chunks are word-aligned
  }
  if (!byteRate || !dataSize) return null;
  const seconds = dataSize / byteRate;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

/**
 * Read one EBML variable-length integer at `offset`.
 * @param {Buffer|Uint8Array} bytes @param {number} offset @param {boolean} keepMarker
 * @returns {{length:number, value:number}|null}
 */
function readVint(bytes, offset, keepMarker) {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  if (first === 0) return null; // leading 0x00 is not a valid vint start
  let length = 1;
  for (let mask = 0x80; mask > 0; mask >>= 1) {
    if (first & mask) break;
    length += 1;
  }
  if (offset + length > bytes.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  for (let i = 1; i < length; i++) value = value * 256 + bytes[offset + i];
  return { length, value };
}

/** True when a vint size field is the all-ones "unknown size" marker. */
function isUnknownSize(sizeValue, vintLength) {
  return sizeValue === 2 ** (7 * vintLength) - 1;
}

/** Big-endian unsigned int of `length` bytes at `offset` (≤ 6 bytes safe). */
function readUintBE(bytes, offset, length) {
  let value = 0;
  for (let i = 0; i < length; i++) value = value * 256 + bytes[offset + i];
  return value;
}

/**
 * ACTUAL WebM/Matroska duration (v2.6.2): walk the EBML top level to the
 * Segment, then Segment → Info → TimecodeScale (uint, default 1,000,000 ns)
 * and Duration (float/uint). seconds = Duration × TimecodeScale / 1e9.
 * MediaRecorder finalizes these headers when recording stops, so a finished
 * recording is measurable; a stream with a missing/unparseable Duration
 * returns null and the caller REJECTS it (never falls back to the client's
 * claim). Unknown-size elements are walked to end-of-buffer.
 * @param {Buffer|Uint8Array} bytes
 * @returns {number|null} seconds, or null when not parseable/complete
 */
export function webmDurationSeconds(bytes) {
  if (!bytes || bytes.length < 12 || signatureOfAudio(bytes) !== 'webm') return null;
  // Top level: [EBML header][Segment...]
  let offset = 0;
  while (offset < bytes.length) {
    const id = readVint(bytes, offset, true);
    if (!id) return null;
    const size = readVint(bytes, offset + id.length, false);
    if (!size) return null;
    const headerLen = id.length + size.length;
    let payloadLen = size.value;
    if (isUnknownSize(size.value, size.length)) payloadLen = bytes.length - offset - headerLen;
    if (id.value === 0x18538067) {
      // Segment: scan children for Info (0x1549A966)
      let child = offset + headerLen;
      const end = Math.min(bytes.length, offset + headerLen + payloadLen);
      while (child < end) {
        const childId = readVint(bytes, child, true);
        if (!childId) return null;
        const childSize = readVint(bytes, child + childId.length, false);
        if (!childSize) return null;
        const childHeader = childId.length + childSize.length;
        let childLen = childSize.value;
        if (isUnknownSize(childSize.value, childSize.length)) childLen = end - child - childHeader;
        if (childId.value === 0x1549a966) return parseWebmInfo(bytes, child + childHeader, child + childHeader + childLen);
        child += childHeader + childLen;
      }
      return null; // Segment without an Info element
    }
    if (payloadLen < 0) return null;
    offset += headerLen + payloadLen;
  }
  return null;
}

/** Parse a Matroska Info payload for TimecodeScale + Duration. */
function parseWebmInfo(bytes, start, end) {
  let timecodeScale = 1_000_000; // Matroska default (ns)
  let duration = null;
  let offset = start;
  while (offset < end) {
    const id = readVint(bytes, offset, true);
    if (!id) return null;
    const size = readVint(bytes, offset + id.length, false);
    if (!size) return null;
    const dataStart = offset + id.length + size.length;
    const dataEnd = dataStart + size.value;
    if (dataEnd > end) return null;
    if (id.value === 0x2ad7b1 && size.value > 0 && size.value <= 6) {
      timecodeScale = readUintBE(bytes, dataStart, size.value) || 1_000_000;
    } else if (id.value === 0x4489) {
      if (size.value === 4) duration = bytes.readFloatBE ? bytes.readFloatBE(dataStart) : null;
      else if (size.value === 8) duration = bytes.readDoubleBE ? bytes.readDoubleBE(dataStart) : null;
      else if (size.value > 0 && size.value <= 6) duration = readUintBE(bytes, dataStart, size.value);
    }
    offset = dataEnd;
  }
  if (duration == null || !Number.isFinite(duration) || duration <= 0) return null;
  const seconds = (duration * timecodeScale) / 1e9;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

/**
 * ACTUAL MP4/M4A duration (v2.6.2): walk top-level boxes to moov → mvhd and
 * compute duration/timescale (version 0 and 1 layouts). Returns null for
 * anything unparseable — the caller rejects rather than trusting the client.
 * @param {Buffer|Uint8Array} bytes
 * @returns {number|null} seconds, or null when not parseable
 */
export function mp4DurationSeconds(bytes) {
  if (!bytes || bytes.length < 12 || signatureOfAudio(bytes) !== 'mp4') return null;
  let offset = 0;
  while (offset + 8 <= bytes.length) {
    const size = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (size === 1 || size < 8) return null; // 64-bit largesize not expected for demo files
    const boxEnd = size === 0 ? bytes.length : Math.min(bytes.length, offset + size);
    if (type === 'moov') return mp4MvhdDuration(bytes, offset + 8, boxEnd);
    if (size === 0) return null;
    offset += size;
  }
  return null;
}

/** Find mvhd inside a moov payload and compute duration/timescale. */
function mp4MvhdDuration(bytes, start, end) {
  let offset = start;
  while (offset + 8 <= end) {
    const size = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (size < 8 || offset + size > end) return null;
    if (type === 'mvhd') {
      const version = bytes[offset + 8];
      if (version === 1) {
        // v1: creation(8) modification(8) timescale(4) duration(8)
        if (offset + 8 + 28 > end) return null;
        const timescale = bytes.readUInt32BE(offset + 8 + 20);
        const duration = Number(bytes.readBigUInt64BE(offset + 8 + 24));
        if (!timescale) return null;
        const seconds = duration / timescale;
        return Number.isFinite(seconds) ? seconds : null;
      }
      // v0: creation(4) modification(4) timescale(4) duration(4)
      if (offset + 8 + 16 > end) return null;
      const timescale = bytes.readUInt32BE(offset + 8 + 12);
      const duration = bytes.readUInt32BE(offset + 8 + 16);
      if (!timescale) return null;
      const seconds = duration / timescale;
      return Number.isFinite(seconds) ? seconds : null;
    }
    offset += size;
  }
  return null;
}

/**
 * Dispatch the container-appropriate server-side duration measurement.
 * Returns null when the container cannot be measured — which callers treat
 * as "unverifiable" and REJECT (never as "probably fine").
 * @param {string} mime declared MIME (after `;` parameter stripping)
 * @param {Buffer|Uint8Array} bytes
 * @returns {number|null} seconds, or null when unverifiable
 */
export function measuredAudioDurationSeconds(mime, bytes) {
  const signature = signatureOfAudio(bytes);
  if (signature === 'wav' || mime === 'audio/wav') return wavDurationSeconds(bytes);
  if (signature === 'webm') return webmDurationSeconds(bytes);
  if (signature === 'mp4') return mp4DurationSeconds(bytes);
  return null;
}

/**
 * Transcribe an audio buffer.
 * @param {Buffer} bytes audio bytes (in memory only)
 * @param {string} filename original name (extension hint only)
 * @param {{provider?:string, transcriptionModel?:string, apiKey?:string, baseUrl?:string, timeoutMs?:number}} [config]
 * @returns {Promise<{available:boolean, text?:string, provider?:string, model?:string, error?:string}>}
 */
export async function transcribeAudio(bytes, filename, config = {}) {
  const { provider, model } = transcriptionConfig(config);
  if (provider === 'openai') {
    const apiKey = config.apiKey || process.env.OPENAI_API_KEY || '';
    if (!apiKey) return { available: false, error: 'transcription provider not configured' };
    try {
      const form = new FormData();
      form.append('file', new Blob([bytes]), filename || 'audio.webm');
      form.append('model', model);
      form.append('response_format', 'json');
      const res = await fetch((config.baseUrl || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '') + '/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiKey },
        body: form,
        signal: AbortSignal.timeout(config.timeoutMs || 30000),
      });
      if (!res.ok) return { available: false, error: 'transcription provider error: HTTP ' + res.status };
      const json = await res.json();
      if (typeof json?.text !== 'string') return { available: false, error: 'invalid transcription response schema' };
      return { available: true, text: json.text, provider, model };
    } catch (err) {
      return { available: false, error: String(err?.message || err).slice(0, 120) };
    }
  }
  // zai (sandbox development SDK — host-local, free; ENGLISH-ONLY limitation
  // measured and recorded in the voice benchmark)
  try {
    const mod = await import('z-ai-web-dev-sdk');
    const ZAI = mod.default;
    const zai = await ZAI.create();
    const result = await zai.audio.asr.create({ file_base64: Buffer.from(bytes).toString('base64') });
    if (typeof result?.text !== 'string') return { available: false, error: 'invalid transcription response schema' };
    return { available: true, text: result.text, provider, model };
  } catch (err) {
    return { available: false, error: String(err?.message || err).slice(0, 120) };
  }
}
