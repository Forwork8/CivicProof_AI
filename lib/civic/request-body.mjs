// Shared byte-bounded JSON reader. Never buffer an unbounded chunked request.
// Timeout and cancellation are bounded even if a stream's cancel hook stalls.
/** @returns {Promise<{ok:false,status:number,error:string}|{ok:true,body:Record<string,any>}>} */
export async function readBoundedJson(request, limit = 12000, timeoutMs = 10000) {
  /** @returns {{ok:false,status:number,error:string}} */
  const fail = (status, error) => ({ok:false, status, error});
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) return fail(413,'Request too large.');
  const reader = request.body?.getReader();
  if (!reader) return fail(400,'Invalid JSON body.');
  let timer;
  const cancel = () => { void reader.cancel().catch(()=>{}); };
  try {
    const timeout = new Promise(resolve => { timer=setTimeout(()=>resolve({timedOut:true}),timeoutMs); });
    const chunks=[]; let size=0;
    while (true) {
      const item=await Promise.race([reader.read(),timeout]);
      if (item.timedOut) { cancel(); return fail(408,'Request body timed out.'); }
      if (item.done) break;
      size+=item.value.byteLength;
      if (size>limit) { cancel(); return fail(413,'Request too large.'); }
      chunks.push(item.value);
    }
    const bytes=new Uint8Array(size); let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if (!body || typeof body!=='object' || Array.isArray(body)) return fail(400,'Expected a JSON object.');
    return {ok:true,body};
  } catch {cancel();return fail(400,'Invalid JSON. Use structured inputs only.');}
  finally {clearTimeout(timer);}
}
