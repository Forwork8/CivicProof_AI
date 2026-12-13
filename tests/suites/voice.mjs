/**
 * Voice gate suite (v2.6.1; extended v2.6.2): the explicit-enable contract,
 * provider resolution, language-honesty distinctions, MIME↔container
 * validation and server-side duration measurement for EVERY accepted
 * container (WAV RIFF, WebM EBML Info, MP4 mvhd) plus the accepted-format
 * policy. All deterministic — no provider is ever invoked here; the live
 * benchmark is scripts/eval-voice.mjs (opt-in).
 */
import {
  voiceEnabled,
  resolveTranscriptionConfig,
  TRANSCRIPTION_LANGUAGES,
  TRANSCRIPTION_VERIFIED_LANGUAGES,
  audioSignatureOk,
  audioFormatRejectedByPolicy,
  measuredAudioDurationSeconds,
  wavDurationSeconds,
  webmDurationSeconds,
  mp4DurationSeconds,
  DURATION_POLICY,
} from '../../lib/civic/voice/transcribe.mjs';

/** Minimal but structurally valid RIFF/WAVE buffer with a chosen duration. */
function makeWav(durationSeconds) {
  const sampleRate = 8000;
  const bitsPerSample = 16;
  const channels = 1;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const dataBytes = Math.round(durationSeconds * byteRate);
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(bitsPerSample, 32);
  buf.writeUInt16LE(channels, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

export async function run(add) {
  // ── Explicit-enable gate: an UNSET variable must not enable voice. ──
  add('VOX-01', 'voice enable gate', true,
    !voiceEnabled({}) && !voiceEnabled({ AI_TRANSCRIPTION_ENABLED: '' })
      && !voiceEnabled({ AI_TRANSCRIPTION_ENABLED: undefined }),
    'an unset/empty AI_TRANSCRIPTION_ENABLED never enables external transcription');
  add('VOX-02', 'voice enable gate', true,
    ['false', '0', 'no', 'TRUEish', 'random'].every((v) => !voiceEnabled({ AI_TRANSCRIPTION_ENABLED: v })),
    'false/0/no/garbage values never enable voice');
  add('VOX-03', 'voice enable gate', true,
    ['1', 'true', 'yes', 'TRUE', 'Yes', ' true '].every((v) => voiceEnabled({ AI_TRANSCRIPTION_ENABLED: v })),
    'only an explicit 1/true/yes (case-insensitive) enables voice');

  // ── Canonical provider resolution: unknown providers are rejected. ──
  add('VOX-04', 'voice provider resolution', true,
    resolveTranscriptionConfig({ AI_TRANSCRIPTION_PROVIDER: 'openai' }).valid === true,
    'known provider resolves valid');
  add('VOX-05', 'voice provider resolution', true,
    !resolveTranscriptionConfig({ AI_TRANSCRIPTION_PROVIDER: 'elevenlabs' }).valid,
    'an unknown explicit provider is rejected — no silent fallback');
  add('VOX-06', 'voice provider resolution', 'openai',
    resolveTranscriptionConfig({ AI_TRANSCRIPTION_PROVIDER: 'openai' }).provider,
    'explicit provider selection is honored');
  add('VOX-07', 'voice provider resolution', 'zai',
    resolveTranscriptionConfig({}).provider,
    'without credentials or an explicit provider the sandbox provider is selected (never paid by default)');

  // ── Language honesty: supported ≠ configured ≠ empirically verified. ──
  add('VOX-08', 'voice language honesty', true,
    TRANSCRIPTION_LANGUAGES.zai.includes('en') && !TRANSCRIPTION_LANGUAGES.zai.includes('bn'),
    'the sandbox provider supports English only per its measured contract');
  add('VOX-09', 'voice language honesty', true,
    TRANSCRIPTION_VERIFIED_LANGUAGES.zai.includes('en') && !TRANSCRIPTION_VERIFIED_LANGUAGES.zai.includes('bn'),
    'empirically verified languages are a strict subset: Bengali is NOT verified for the sandbox provider');
  add('VOX-10', 'voice language honesty', true,
    Array.isArray(TRANSCRIPTION_VERIFIED_LANGUAGES.openai) && TRANSCRIPTION_VERIFIED_LANGUAGES.openai.length === 0,
    'no language is empirically verified for the openai provider yet (no authorized credentials, no benchmark run)');

  // ── MIME ↔ container validation. ──
  add('VOX-11', 'audio validation', true,
    audioSignatureOk('audio/wav', makeWav(1)) === true,
    'a genuine WAV passes the signature check');
  add('VOX-12', 'audio validation', true,
    audioSignatureOk('audio/wav', Buffer.from('not an audio file at all........')) === false,
    'a text body declared as WAV fails');
  add('VOX-13', 'audio validation', true,
    audioSignatureOk('audio/mpeg', makeWav(1)) === false,
    'a WAV container declared as MP3 fails (signature must match the declaration)');
  add('VOX-14', 'audio validation', true,
    audioSignatureOk('audio/webm', makeWav(1)) === false,
    'a WAV container declared as webm fails');

  // ── Actual WAV duration measured from the RIFF header. ──
  add('VOX-15', 'audio duration validation', true,
    Math.abs(wavDurationSeconds(makeWav(2)) - 2) < 0.01,
    'a 2-second WAV is measured as 2 seconds from the header');
  add('VOX-16', 'audio duration validation', true,
    Math.abs(wavDurationSeconds(makeWav(31)) - 31) < 0.01,
    'a 31-second WAV is measured as 31 seconds (over the 30 s bound)');
  add('VOX-17', 'audio duration validation', null,
    wavDurationSeconds(Buffer.from('RIFF....WAVEjunkjunkjunkjunkjunkjunkjunk')),
    'an unparseable body yields null (unknown ≠ valid)');
  add('VOX-18', 'audio duration validation', null,
    wavDurationSeconds(makeWav(0.001).subarray(0, 20)),
    'a truncated header yields null');

  // ── v2.6.2: server-side duration measurement for WebM (EBML) ──────────
  const ebmlSize = (value) => {
    if (value < 0x80) { const b = Buffer.alloc(1); b.writeUInt8(value | 0x80); return b; }
    const b = Buffer.alloc(2); b.writeUInt16BE(value | 0x4000); return b;
  };
  const el = (id, payload) => Buffer.concat([id, ebmlSize(payload.length), payload]);
  const makeWebm = (durationUnits, timescale, { omitDuration = false } = {}) => {
    const ebmlHeader = el(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(8, 1));
    const children = [];
    const scale = Buffer.alloc(4); scale.writeUInt32BE(timescale);
    children.push(el(Buffer.from([0x2a, 0xd7, 0xb1]), scale));
    if (!omitDuration) {
      const d = Buffer.alloc(8); d.writeDoubleBE(durationUnits);
      children.push(el(Buffer.from([0x44, 0x89]), d));
    }
    const info = el(Buffer.from([0x15, 0x49, 0xa9, 0x66]), Buffer.concat(children));
    // Segment id + unknown-size marker (how MediaRecorder streams), then Info.
    const segmentUnknown = Buffer.from([0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    return Buffer.concat([ebmlHeader, segmentUnknown, info, Buffer.alloc(64)]);
  };
  add('VOX-19', 'audio duration validation', true,
    Math.abs(webmDurationSeconds(makeWebm(5000, 1_000_000)) - 5) < 0.001,
    'a 5-second WebM is measured from the EBML Info (TimecodeScale + Duration)');
  add('VOX-20', 'audio duration validation', true,
    Math.abs(webmDurationSeconds(makeWebm(45000, 1_000_000)) - 45) < 0.001,
    'a 45-second WebM is measured as 45 s (over the 30 s bound) — not the client claim');
  add('VOX-21', 'audio duration validation', null,
    webmDurationSeconds(makeWebm(0, 1_000_000, { omitDuration: true })),
    'a WebM without a Duration element is UNVERIFIABLE (null) — callers reject it, never trust the declared duration');

  // ── v2.6.2: server-side duration measurement for MP4/M4A (moov/mvhd) ──
  const box = (type, payload) => {
    const b = Buffer.alloc(8 + payload.length);
    b.writeUInt32BE(8 + payload.length, 0); b.write(type, 4, 'ascii'); payload.copy(b, 8);
    return b;
  };
  const makeMp4 = (durationTicks, timescale) => {
    const mvhd = Buffer.alloc(100);
    mvhd.writeUInt32BE(0, 0); // version 0
    mvhd.writeUInt32BE(timescale, 12);
    mvhd.writeUInt32BE(durationTicks, 16);
    return Buffer.concat([box('ftyp', Buffer.from('M4A isom')), box('moov', box('mvhd', mvhd)), Buffer.alloc(32)]);
  };
  add('VOX-22', 'audio duration validation', true,
    Math.abs(mp4DurationSeconds(makeMp4(7000, 1000)) - 7) < 0.001,
    'a 7-second MP4 is measured from moov/mvhd (timescale + duration)');
  add('VOX-23', 'audio duration validation', true,
    Math.abs(mp4DurationSeconds(makeMp4(60000, 1000)) - 60) < 0.001,
    'a 60-second MP4 is measured as 60 s (over the bound)');
  add('VOX-24', 'audio duration validation', null,
    mp4DurationSeconds(makeMp4(7000, 1000).subarray(0, 30)),
    'a truncated moov box is UNVERIFIABLE (null)');

  // ── v2.6.2: accepted-format policy + the dispatcher ────────────────────
  add('VOX-25', 'audio validation', true,
    Math.abs(measuredAudioDurationSeconds('audio/webm', makeWebm(5000, 1_000_000)) - 5) < 0.001
      && Math.abs(measuredAudioDurationSeconds('audio/mp4', makeMp4(7000, 1000)) - 7) < 0.001
      && Math.abs(measuredAudioDurationSeconds('audio/wav', makeWav(2)) - 2) < 0.001,
    'the dispatcher measures the correct parser per container');
  const oggBytes = Buffer.concat([Buffer.from([0x4f, 0x67, 0x67, 0x53]), Buffer.alloc(40)]);
  const mp3Bytes = Buffer.concat([Buffer.from([0xff, 0xe0]), Buffer.alloc(40)]);
  add('VOX-26', 'audio validation', true,
    audioFormatRejectedByPolicy(oggBytes) && audioFormatRejectedByPolicy(mp3Bytes)
      && !audioSignatureOk('audio/ogg', oggBytes) && !audioSignatureOk('audio/mpeg', mp3Bytes),
    'Ogg and MP3 are detected but NOT accepted — their duration cannot be verified server-side');
  add('VOX-27', 'audio validation', true,
    typeof DURATION_POLICY === 'object' && DURATION_POLICY['audio/webm'].includes('EBML')
      && DURATION_POLICY['audio/mp4'].includes('mvhd') && DURATION_POLICY.rejected.includes('ogg'),
    'the per-container duration-verification policy is published, not implied');

  return { suite: 'voice' };
}
