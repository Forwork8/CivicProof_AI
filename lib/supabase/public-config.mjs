// Public configuration is usable only after the operator applies migration
// 0005 and explicitly enables the workflow. Never accept a service key.
export function reviewConfigReady(url,key,enabled){
  if(enabled!=='true'||typeof key!=='string'||!key||typeof url!=='string')return false;
  try{
    const u=new URL(url);
    if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return false;
    if(key.startsWith('sb_publishable_'))return true;
    const parts=key.split('.');
    if(parts.length!==3)return false;
    const claims=JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));
    return claims.role==='anon';
  }catch{return false;}
}
export function safeReviewNext(value){
  if(typeof value!=='string'||value.length>200||/[\\\\\u0000-\u001f\u007f]/.test(value)||value.startsWith('//'))return '/account';
  return /^\/(?:account|review|admin)(?:\/[-a-zA-Z0-9]+)*$/.test(value)?value:'/account';
}
