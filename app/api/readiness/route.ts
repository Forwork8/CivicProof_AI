import { resolveAIConfig, providerStatus } from '@/lib/civic/ai/provider.mjs';
import { sharedStoreConfigured } from '@/lib/civic/ai/limits.mjs';
import { supabaseConfigured } from '@/lib/supabase/server';
import { APP_VERSION } from '@/lib/civic/release.mjs';
export const dynamic='force-dynamic';
/** Passive readiness report: no paid inference, no secret values, no hosted
 * database assertion. A configured dependency is not a verified dependency. */
export async function GET(){
  const config=resolveAIConfig();
  const ai=await providerStatus(config);
  return Response.json({
    release:APP_VERSION,
    commit:process.env.NEXT_PUBLIC_GIT_COMMIT_SHA || 'unavailable',
    syntheticOnly:true,
    ai:{state:ai.state,provider:ai.provider,model:ai.verifiedModel,verifiedAt:ai.verifiedAt,scope:'runtime-instance (not deployment-wide)',paidStoreConfigured:sharedStoreConfigured()},
    review:{state:supabaseConfigured()?'CONFIGURED_UNVERIFIED':'DISABLED',hostedRlsVerified:false,migrationRequired:'0005_review_transaction.sql'},
    productionReady:false,
    note:'Configuration and local runtime status only; hosted end-to-end verification and specialist review are separate gates.'
  },{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
