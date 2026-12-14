# Voice intelligence

Multilingual voice input for citizens who find typing difficult — feeding the SAME validated, evidence-grounded assistant pipeline (never a separate chatbot).

## Implementation

- **Recording (`components/civic/voice-input.tsx`)**: explicit privacy-boundary disclosure → consent → `getUserMedia` + `MediaRecorder` (visible indicator, 30-second hard limit, stop/cancel at any time). Microphone tracks are always stopped (stop, cancel, unmount, route change). Handles: permission denied, no microphone, unsupported browser, empty recording, oversized recording, provider failure, cancellation.
- **Transcription endpoint (`POST /api/transcribe`)**: bounded 1.5 MB multipart audio; MIME allowlist + container-signature validation (WebM/MP4/MP3/OGG/WAV); per-IP request window + a SEPARATE daily transcription budget; providers never see anything but the audio itself; responses schema-validated; audio is consumed in memory and NEVER persisted; honest 503 (never a fake transcript) when unavailable. `GET /api/transcribe` reports capability status without any provider call.
- **Providers (`lib/civic/voice/transcribe.mjs`, server-only)**: `openai` (Whisper-family, model `AI_TRANSCRIPTION_MODEL`, default gpt-4o-mini-transcribe — no retired hardcode) and `zai` (free sandbox SDK). The transcript is EDITABLE by the citizen and only enters the assistant after explicit confirmation, then passes through the same privacy redaction as typed questions.
- **Privacy boundary (disclosed in the UI before recording)**: audio goes to the external provider BEFORE any text redaction can happen — recordings must stay fictional and non-sensitive; Presidio does NOT protect voice (and is never claimed to). Audio is not retained by default.

## Measured benchmark (`npm run test:voice` → `public/reports/voice-evaluation.json`)

30 fictional utterances — 10 Bengali, 10 English, 10 Banglish — spoken by SYNTHESIZED TTS (labeled as such; no human participants were recorded). Metrics: WER, CER, domain-term recognition, latency, failure rate.

**Honest findings (sandbox zai provider):** see the generated report for the current measured numbers. Headline from this environment: the sandbox ASR model does NOT support Bengali speech (it returns garbled English phonemes; bn WER > 1.0), transcribes English with domain-term errors (e.g. "NID" → "nicknames"), and the free provider rate-limits bursts (handled by the UI's honest error path). These are MEASURED limitations of the demonstration provider, recorded — not generalized into any multilingual accuracy claim. A production deployment must use an authorized speech provider and re-run this benchmark.

## Not claimed

No claim of equal language support, no claim that browser-native speech recognition is local (not used here), no claim that voice privacy is guaranteed, no accuracy claim from a single recording.

## Activation (deployment owner action)

Voice is disabled by default and the citizen interface explains it in one concise sentence; the exact server-side configuration lives here in the technical documentation. To enable it, the deployment owner sets ALL of:

- `AI_TRANSCRIPTION_ENABLED=true` — explicit opt-in; an unset or false value never enables voice
- `AI_TRANSCRIPTION_PROVIDER=openai` (a Whisper-family multilingual provider; `zai` is the host-local sandbox SDK and must not be presented as a multilingual demonstration)
- `OPENAI_API_KEY` (server-side only)
- `AI_TRANSCRIPTION_MODEL` — optional; defaults to `gpt-4o-mini-transcribe`

After activation, run `npm run test:voice` (provider-aware; it refuses to run without the explicit gate) and record the provider/model identity in the capability registry. Verify Bengali, English and Banglish separately and keep voice disabled if any language's tested behavior is inadequate for the demonstration.
