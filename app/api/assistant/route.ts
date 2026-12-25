import { answerQuery } from '@/lib/civic/ai/generate.mjs';
import { resolveAIConfig, providerStatus } from '@/lib/civic/ai/provider.mjs';
import { consumeAIRequest } from '@/lib/civic/ai/limits.mjs';

export async function GET() {
  const config = resolveAIConfig();
  const status = await providerStatus(config);
  return Response.json({
    version: '0.3.0',
    assistant: 'CivicProof evidence-grounded assistant',
    ai: {
      state: status.state,
      provider: status.provider,
      available: status.available,
      chatModel: status.verifiedModel || config.chatModel,
      verifiedModel: status.verifiedModel,
      verifiedAt: status.verifiedAt,
      reason: status.reason,
      note: status.provider === 'zai'
        ? 'zai is a sandbox demonstration provider; any verification applies to this host, not a production deployment'
        : 'status renders cached verification only; rendering never performs inference',
      embeddings: 'not available in this environment (labeled local fallback active)',
    },
    limits: config.limits,
    privacy: 'Questions are redacted before any external inference; raw text and personal data are never logged or stored.',
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  }, { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export async function POST(request: Request) {
  // Input validation phase: every failure here is the caller's fault and maps
  // to a 4xx status the client can act on (v2.7.0 review fix: a malformed
  // request and a crashed dependency used to share one catch-all 400).
  let raw: string;
  try {
    const size = Number(request.headers.get('content-length') || 0);
    if (size > 12000) return Response.json({ error: 'Request too large' }, { status: 413 });
    raw = await request.text();
    if (raw.length > 12000) return Response.json({ error: 'Request too large' }, { status: 413 });
  } catch {
    return Response.json({ error: 'The request body could not be read.' }, { status: 400 });
  }
  let body: { query?: unknown; sessionId?: unknown; context?: unknown };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return Response.json({ error: 'Expected a JSON object.' }, { status: 400 });
    }
    body = parsed;
  } catch {
    return Response.json({ error: 'Invalid JSON. Use structured questions only.' }, { status: 400 });
  }
  if (typeof body.query !== 'string' || !body.query.trim()) return Response.json({ error: 'A query is required' }, { status: 400 });
  // Generation phase (including the shared rate-limit dependency): an
  // exception here is a SERVER failure, never an input error — the client
  // gets a retryable 500, not "correct your question". Gate denials still
  // return their own 429.
  try {
    const config = resolveAIConfig();
    const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
    const gate = await consumeAIRequest({ sessionId: typeof body.sessionId === 'string' ? body.sessionId.slice(0, 64) : undefined, ip, provider: config.provider, limits: config.limits });
    if (!gate.allowed) return Response.json({ error: 'Rate limit reached (' + gate.reason + '). Try again later.', scope: gate.scope || 'unknown' }, { status: 429, headers: { 'Retry-After': String(gate.retryAfterSeconds || 3600) } });
    const context: Record<string, unknown> =
      body.context && typeof body.context === 'object' && !Array.isArray(body.context) ? (body.context as Record<string, unknown>) : {};
    const result = await answerQuery(body.query, context);
    return Response.json(result, { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch (err) {
    // Server-side log only: the message of the error, never the question.
    console.error('assistant generation failed:', err instanceof Error ? err.message : String(err));
    return Response.json(
      { error: 'The assistant is temporarily unavailable. Please retry in a moment.' },
      { status: 500, headers: { 'Retry-After': '30' } }
    );
  }
}
