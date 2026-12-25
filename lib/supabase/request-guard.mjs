// Cookie-authenticated writes must be same-origin JSON and bounded even when
// Content-Length is absent. This is not an authentication substitute.
/** @returns {Promise<{ok:false,status:number,error:string}|{ok:true,body:Record<string,any>}>} */
export async function readWorkflowRequest(request, limit=20000) {
  /** @returns {{ok:false,status:number,error:string}} */
  const fail = (status,error) => ({ok:false,status,error});
  try {
    const origin=request.headers.get('origin');
    if (!origin || new URL(origin).origin !== new URL(request.url).origin || origin !== new URL(origin).origin) return fail(403,'Invalid origin.');
  } catch { return fail(403,'Invalid origin.'); }
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415,'JSON content type required.');
  const declared=request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared)>limit)) return fail(413,'Payload too large.');
  try {
    const reader=request.body?.getReader();
    if (!reader) return fail(400,'Invalid JSON body.');
    const chunks=[];let size=0;
    while(true){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();return fail(413,'Payload too large.');}
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(!body || typeof body!=='object'||Array.isArray(body))return fail(400,'Expected a JSON object.');
    return {ok:true,body};
  } catch {return fail(400,'Invalid JSON body.');}
}
export const isUuid = value => typeof value==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
