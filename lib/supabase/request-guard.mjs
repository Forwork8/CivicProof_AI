import {readBoundedJson} from '../civic/request-body.mjs';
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
  return readBoundedJson(request,limit);
}
export const isUuid = value => typeof value==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
