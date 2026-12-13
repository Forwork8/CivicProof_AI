'use client';

/**
 * Voice input for the assistant — final voice-repair rewrite.
 *
 * Explicit lifecycle (every state has visible feedback):
 *   checking → unavailable | idle → consent → requesting-permission →
 *   recording → transcribing → ready | error (with message).
 *
 * Before recording: the capability endpoint (GET /api/transcribe) is checked
 * ONCE so a disabled/unconfigured deployment never offers a live microphone
 * — the button renders clearly disabled with the honest reason and the exact
 * owner action. The privacy boundary (audio leaves this tab to an external
 * provider BEFORE redaction) is disclosed and consented; the endpoint also
 * enforces the consent field.
 *
 * While recording: elapsed seconds, 30 s maximum, Stop and Cancel.
 * After stopping: immediate Transcribing state with processing feedback,
 * duplicate submissions blocked, AbortController-based cancellation and a
 * bounded 60 s deadline.
 * After success: the REAL recognized text is shown, editable, and inserted
 * into the assistant input only when the citizen presses "Use this question"
 * — nothing is sent automatically.
 *
 * Microphone tracks are always stopped and timers/requests cleared on stop,
 * cancel, new recording, route change and unmount. Stale responses are
 * discarded via a generation counter plus AbortController.
 */
import React, { useEffect, useRef, useState } from 'react';

const MAX_MS = 30000;
const TRANSCRIBE_TIMEOUT_MS = 60000;
/** Recording formats requested from the browser, with the upload extension derived from the ACTUAL container.
 *  Server-accepted containers only (v2.6.2): WebM and MP4 are the MediaRecorder
 *  formats whose duration the server measures (EBML Info / moov-mvhd). Ogg and
 *  MP3 are intentionally absent — the server rejects them because their
 *  duration cannot be bounded server-side without full codec parsing. */
const CANDIDATE_MIMES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4'];
const EXT_OF_MIME: Record<string, string> = {
  'audio/webm': '.webm',
  'audio/mp4': '.mp4',
};

type Stage =
  | 'checking'
  | 'unavailable'
  | 'idle'
  | 'consent'
  | 'requesting'
  | 'recording'
  | 'transcribing'
  | 'ready';

type Capability = {
  state: 'disabled' | 'not-configured' | 'configured-unverified' | 'provider-unavailable' | string;
  enabled: boolean;
  provider?: string;
  model?: string;
  languages?: { supported?: string[]; verified?: string[] };
  maxSeconds?: number;
  reason?: string;
  ownerAction?: string;
};

export default function VoiceInput({ lang, onConfirm }: { lang: 'en' | 'bn'; onConfirm: (text: string) => void }) {
  const t = (en: string, bn: string) => (lang === 'bn' ? bn : en);
  const [stage, setStage] = useState<Stage>('checking');
  const [error, setError] = useState('');
  const [transcript, setTranscript] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [capability, setCapability] = useState<Capability | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const genRef = useRef(0);
  const startedAtRef = useRef(0);

  // ── Capability check on mount (one GET; never an inference call) ──
  useEffect(() => {
    let cancelled = false;
    fetch('/api/transcribe', { signal: AbortSignal.timeout(8000) })
      .then(async (res) => {
        const data = (await res.json()) as Capability;
        if (cancelled) return;
        setCapability(data);
        setStage(data.state === 'not-configured' || data.state === 'disabled' ? 'unavailable' : 'idle');
      })
      .catch(() => {
        if (!cancelled) setStage('unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Cleanup: microphone off, timers cleared, in-flight upload aborted ──
  const cleanup = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
  };
  useEffect(() => {
    return () => {
      genRef.current += 1; // invalidate any pending async continuation
      cleanup();
      if (recorderRef.current?.state === 'recording') {
        try { recorderRef.current.stop(); } catch { /* already stopped */ }
      }
    };
  }, []);

  function pickMime(): string | null {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return null;
    for (const m of CANDIDATE_MIMES) {
      if (MediaRecorder.isTypeSupported(m)) return m;
    }
    return null;
  }

  function startRecording() {
    setError('');
    const generation = ++genRef.current;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStage('idle');
      setError(t('Voice recording is not supported by this browser.', 'এই ব্রাউজারে ভয়েস রেকর্ডিং সমর্থিত নয়।'));
      return;
    }
    const mime = pickMime();
    if (!mime) {
      setStage('idle');
      setError(t('This browser cannot record an audio format this service accepts. Please type your question instead.', 'এই ব্রাউজারে গ্রহণযোগ্য অডিও ফরম্যাট রেকর্ড করা যায় না। অনুগ্রহ করে লিখে প্রশ্ন করুন।'));
      return;
    }
    setStage('requesting');
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        if (generation !== genRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        recorderRef.current = recorder;
        chunksRef.current = [];
        recorder.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);
        recorder.onstop = () => {
          cleanup();
          if (generation !== genRef.current) return; // cancelled — discard
          const actualMime = (recorder.mimeType || mime || 'audio/webm').split(';')[0];
          const blob = new Blob(chunksRef.current, { type: actualMime });
          if (blob.size < 1200) {
            setStage('idle');
            setError(t('The recording was empty — hold the button a moment longer.', 'রেকর্ডিং খালি — একটু বেশি সময় ধরে রাখুন।'));
            return;
          }
          // The measured recording duration travels with the upload so the
          // server can bound it without trusting the audio alone.
          const durationMs = Math.max(0, Date.now() - startedAtRef.current);
          // Transcribing: immediate, cancellable, duplicate-proof, bounded.
          setStage('transcribing');
          const controller = new AbortController();
          abortRef.current = controller;
          const ext = EXT_OF_MIME[actualMime] || '.webm';
          const form = new FormData();
          form.append('audio', blob, 'question' + ext);
          form.append('consent', 'true');
          form.append('durationMs', String(durationMs));
          const deadline = setTimeout(() => controller.abort(), TRANSCRIBE_TIMEOUT_MS);
          fetch('/api/transcribe', { method: 'POST', body: form, signal: controller.signal })
            .then(async (res) => {
              const data = (await res.json()) as { text?: string; error?: string };
              if (generation !== genRef.current) return;
              if (!res.ok || !data.text) throw new Error(data.error || 'Transcription failed.');
              setTranscript(data.text);
              setError('');
              setStage('ready');
            })
            .catch((e) => {
              if (generation !== genRef.current) return;
              const aborted = e?.name === 'AbortError';
              setError(
                aborted
                  ? t('Transcription was cancelled or timed out.', 'ট্রান্সক্রিপশন বাতিল বা সময়সীমা শেষ।')
                  : e instanceof Error
                    ? e.message
                    : 'Transcription failed.'
              );
              setStage('idle');
            })
            .finally(() => {
              clearTimeout(deadline);
              if (abortRef.current === controller) abortRef.current = null;
            });
        };
        recorder.start();
        startedAtRef.current = Date.now();
        setStage('recording');
        setElapsed(0);
        timerRef.current = setInterval(() => {
          setElapsed((s) => {
            if (s + 1 >= MAX_MS / 1000) recorder.state === 'recording' && recorder.stop();
            return s + 1;
          });
        }, 1000);
      })
      .catch((err) => {
        if (generation !== genRef.current) return;
        setStage('idle');
        const denied = err?.name === 'NotAllowedError';
        setError(
          denied
            ? t('Microphone permission was denied. You can type your question instead.', 'মাইক্রোফোনের অনুমতি দেওয়া হয়নি। আপনি লিখে প্রশ্ন করতে পারেন।')
            : t('No microphone is available on this device. You can type your question instead.', 'এই ডিভাইসে মাইক্রোফোন নেই। আপনি লিখে প্রশ্ন করতে পারেন।')
        );
      });
  }

  function cancel() {
    genRef.current += 1; // discard any pending continuation
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    cleanup();
    setStage(capability && capability.state !== 'not-configured' && capability.state !== 'disabled' ? 'idle' : 'unavailable');
    setTranscript('');
    setError('');
  }

  // ── Unavailable: clearly disabled with the honest reason ──────────────
  if (stage === 'checking') {
    return <p className="microcopy">{t('Checking voice availability…', 'ভয়েস সুবিধা পরীক্ষা হচ্ছে…')}</p>;
  }

  if (stage === 'unavailable') {
    const reason = capability?.reason
      || t('Voice transcription is not available on this deployment.', 'এই ডেপ্লয়মেন্টে ভয়েস ট্রান্সক্রিপশন নেই।');
    return (
      <div className="voice-unavailable">
        <button className="button secondary" disabled type="button">
          🎙 {t('Ask by voice (unavailable)', 'ভয়েসে জিজ্ঞাসা (সহ নেই)')}
        </button>
        <p className="microcopy">
          {t(
            'Voice transcription is unavailable on this deployment — the microphone action is disabled. Typed questions in Bengali, English and Banglish remain fully available.',
            'এই ডেপ্লয়মেন্টে ভয়েস ট্রান্সক্রিপশন নেই — মাইক্রোফোন বন্ধ রাখা হয়েছে। বাংলা, ইংরেজি ও বাংলিশে লিখিত প্রশ্ন সম্পূর্ণ চালু আছে।'
          )}
        </p>
        <p className="microcopy">{reason}</p>
        {capability?.ownerAction && (
          <details className="voice-owner-action">
            <summary>{t('Deployment owner action required', 'ডেপ্লয়মেন্ট মালিকের কাজ দরকার')}</summary>
            <p className="microcopy">{capability.ownerAction}</p>
          </details>
        )}
      </div>
    );
  }

  if (stage === 'idle') {
    return (
      <div>
        <button className="button secondary" onClick={() => setStage('consent')} type="button">
          🎙 {t('Ask by voice', 'ভয়েসে জিজ্ঞাসা')}
        </button>
        {error && <p className="microcopy">{error}</p>}
      </div>
    );
  }

  if (stage === 'consent') {
    return (
      <div className="panel">
        <h4>{t('Voice privacy boundary', 'ভয়েসের গোপনীয়তা সীমা')}</h4>
        <p className="microcopy">
          {t(
            'Recording sends your AUDIO to an external transcription service before any redaction can happen. Speak only your question — never identity numbers, addresses or private details. The audio is not stored; the transcript stays editable in your browser before you confirm.',
            'রেকর্ডিং আপনার অডিও বাইরের ট্রান্সক্রিপশন সেবায় পাঠায় — রিড্যাকশনের আগেই। কেবল প্রশ্ন বলুন — পরিচয়ের নম্বর, ঠিকানা বা ব্যক্তিগত তথ্য কখনো নয়। অডিও সংরক্ষিত হয় না; লিখিত রূপ নিশ্চিত করার আগে আপনি সম্পাদনা করতে পারেন।'
          )}
        </p>
        <div className="button-row">
          <button className="button primary" onClick={startRecording}>
            {t('I understand — start recording (max 30s)', 'বুঝেছি — রেকর্ড শুরু (সর্বোচ্চ ৩০ সেকেন্ড)')}
          </button>
          <button className="button secondary" onClick={() => setStage('idle')}>
            {t('Cancel', 'বাতিল')}
          </button>
        </div>
      </div>
    );
  }

  if (stage === 'requesting') {
    return (
      <div className="panel">
        <h4>{t('Waiting for microphone permission…', 'মাইক্রোফোনের অনুমতির জন্য অপেক্ষা…')}</h4>
        <div className="button-row">
          <button className="button secondary" onClick={cancel}>
            {t('Cancel', 'বাতিল')}
          </button>
        </div>
      </div>
    );
  }

  if (stage === 'recording') {
    return (
      <div className="panel">
        <h4>
          ⏺ {t('Recording…', 'রেকর্ড হচ্ছে…')} {elapsed}s / 30s
        </h4>
        <div className="button-row">
          <button
            className="button primary"
            onClick={() => recorderRef.current?.state === 'recording' && recorderRef.current.stop()}
          >
            {t('Stop and transcribe', 'থামিয়ে লেখায় রূপান্তর')}
          </button>
          <button className="button secondary" onClick={cancel}>
            {t('Cancel', 'বাতিল')}
          </button>
        </div>
      </div>
    );
  }

  if (stage === 'transcribing') {
    return (
      <div className="panel">
        <h4>
          {t('Transcribing your recording…', 'আপনার রেকর্ডিং লেখায় রূপান্তর হচ্ছে…')}
        </h4>
        <p className="microcopy">{t('This can take a few seconds. You can cancel and type instead.', 'কয়েক সেকেন্ড লাগতে পারে। চাইলে বাতিল করে লিখে প্রশ্ন করুন।')}</p>
        <div className="button-row">
          <button className="button secondary" onClick={cancel}>
            {t('Cancel transcription', 'ট্রান্সক্রিপশন বাতিল')}
          </button>
        </div>
      </div>
    );
  }

  // stage === 'ready' — editable transcript; the citizen decides what is used.
  return (
    <div className="panel">
      <h4>{t('Edit the transcript before sending', 'পাঠানোর আগে লেখাটি সংশোধন করুন')}</h4>
      <textarea value={transcript} rows={3} maxLength={600} onChange={(e) => setTranscript(e.target.value)} />
      <p className="microcopy">
        {t('Remove anything sensitive — this text will go through the same privacy redaction as typed questions.', 'সংবেদনশীল কিছু মুছে দিন — এই লেখা টাইপ করা প্রশ্নের মতোই গোপনীয়তা ফিল্টার পাবে।')}
      </p>
      <div className="button-row">
        <button
          className="button primary"
          disabled={!transcript.trim()}
          onClick={() => {
            onConfirm(transcript.trim());
            setStage('idle');
            setTranscript('');
          }}
        >
          {t('Use this question', 'এই প্রশ্ন ব্যবহার করুন')}
        </button>
        <button className="button secondary" onClick={cancel}>
          {t('Discard', 'বাতিল করুন')}
        </button>
      </div>
      {error && <p className="microcopy">{error}</p>}
    </div>
  );
}
