import {readBoundedJson} from '@/lib/civic/request-body.mjs';
import {checkDemand,evaluateRequirements,sources,rules} from '@/lib/civic/engine.mjs';
export async function GET(){return Response.json({version:'0.1.0',sources,rules,model:'none',storage:'browser session',review:'Specialist review pending'},{headers:{'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'}})}
export async function POST(request:Request){
  const parsed=await readBoundedJson(request);
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  if(!parsed.ok)return Response.json({error:parsed.error},{status:parsed.status,headers});
  const body=parsed.body;
  const context=body.context && typeof body.context==='object' && !Array.isArray(body.context)?body.context:{};
  const documents=body.documents && typeof body.documents==='object' && !Array.isArray(body.documents)?body.documents:{};
  if(body.action==='check' && (typeof body.query!=='string'||!body.query.trim()||body.query.length>2000))return Response.json({error:'Enter a request between 1 and 2,000 characters.'},{status:400,headers});
  try{
    if(body.action==='check')return Response.json(checkDemand(body.query,context),{headers});
    if(body.action==='requirements')return Response.json(evaluateRequirements(context,documents),{headers});
    return Response.json({error:'Unsupported action'},{status:400,headers});
  }catch{return Response.json({error:'Evidence service temporarily unavailable.'},{status:500,headers});}
}
