/**
 * Browser-only OCR adapter (lazy-loaded; never imported on the server).
 * Lifecycle contract:
 *  - one shared Tesseract worker, reused across documents (no per-document
 *    cold start), never retaining previous document text;
 *  - overlapping tasks are rejected — one OCR run at a time;
 *  - cancellation via AbortSignal, timeout guard, honest failure surfaces;
 *  - worker termination on session clear releases resources.
 *
 * Tesseract.js loads from a pinned CDN — this is documented, and offline
 * operation is never claimed while language assets must still be downloaded.
 */

export const OCR_CONFIG = Object.freeze({
  tesseractUrl: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
  languages: 'eng+ben',
  timeoutMs: 90000,
});

let workerPromise = null;
let scriptPromise = null;
let activeRun = null;

function ensureScript() {
  if (window.Tesseract) return Promise.resolve();
  if (!scriptPromise) {
    const loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = OCR_CONFIG.tesseractUrl;
      script.onload = resolve;
      script.onerror = () => reject(new Error('OCR download unavailable. Try the sample TXT or enter fields manually.'));
      document.head.appendChild(script);
    });
    scriptPromise = loading;
    loading.catch(() => { if (scriptPromise === loading) scriptPromise = null; });
  }
  return scriptPromise;
}

function ensureWorker() {
  if (!workerPromise) {
    const pending = ensureScript().then(() => window.Tesseract.createWorker(OCR_CONFIG.languages));
    workerPromise = pending;
    pending.catch(() => { if (workerPromise === pending) workerPromise = null; });
  }
  return workerPromise;
}

// Detach first. A hung initialization/termination must not block the caller
// or clear the replacement worker when it eventually settles.
function discardWorker(pending) {
  if (workerPromise === pending) workerPromise = null;
  if (pending) void pending.then(worker => worker.terminate()).catch(() => {});
}

/** One in-flight task, including cold start. Abort/timeout bounds the entire
 * operation even when script loading, worker initialization or termination
 * is unresponsive. Late workers are discarded without touching a new run.
 */
export async function recognizeImage(input, options = {}) {
  if (activeRun) throw new Error('An OCR task is already running — wait for it to finish.');
  if (options.signal?.aborted) throw new Error('OCR cancelled.');
  const run = { cancelled: false, cancel: null, pending: null };
  activeRun = run;
  let timer;
  const onAbort = () => run.cancel?.();
  try {
    const bounded = new Promise((_, reject) => {
      run.cancel = () => { run.cancelled = true; reject(new Error('OCR cancelled.')); };
      timer = setTimeout(() => { run.cancelled = true; reject(new Error('OCR timed out.')); }, options.timeoutMs ?? OCR_CONFIG.timeoutMs);
      options.signal?.addEventListener('abort', onAbort, { once: true });
    });
    run.pending = ensureWorker();
    const work = run.pending.then(worker => {
      if (run.cancelled) throw new Error('OCR cancelled.');
      return worker.recognize(input);
    });
    const result = await Promise.race([work, bounded]);
    const words = Array.isArray(result?.data?.words)
      ? result.data.words.map((w) => ({ text: w.text, confidence: typeof w.confidence === 'number' ? w.confidence : null })).filter((w) => w.text)
      : [];
    return {
      text: result?.data?.text ?? '',
      confidence: typeof result?.data?.confidence === 'number' ? result.data.confidence : null,
      words,
    };
  } catch (err) {
    run.cancelled = true;
    // A session clear may already have discarded this worker.
    if (run.pending && workerPromise === run.pending) discardWorker(run.pending);
    throw err;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
    if (activeRun === run) activeRun = null;
  }
}

/** Cancel the active run, including initialization, and release the worker
 * asynchronously. Session clear cannot hang on third-party worker promises.
 */
export async function terminateOcr() {
  const run = activeRun;
  if (run) run.cancel?.();
  activeRun = null;
  discardWorker(workerPromise);
}

/** Test hook: reset module state without terminating (unit tests only). */
export function resetOcrForTest() {
  workerPromise = null;
  scriptPromise = null;
  activeRun = null;
}
