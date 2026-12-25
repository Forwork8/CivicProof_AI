'use client';

/**
 * Login (Phase 5): email one-time-code sign-in for authorized accounts.
 * Registration into privileged roles is impossible from here — roles come
 * only from provisioned role_assignments (service-side). When Supabase is
 * not configured, the page explains the honest disabled state: no fake
 * login, no mock dashboard.
 */
import React, { useState } from 'react';
import Link from 'next/link';
import { safeReviewNext } from '@/lib/supabase/public-config.mjs';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase/client';

export default function LoginPage() {
  const configured = isSupabaseConfigured();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [token,setToken] = useState('');
  const [busy,setBusy] = useState(false);
  const destination=()=>safeReviewNext(new URLSearchParams(window.location.search).get('next'));

  async function requestCode(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: window.location.origin + '/auth/callback?next=' + encodeURIComponent(destination()) },
      });
      if (err) throw err;
      setSent(true);
    } catch {
      setError('Sign-in could not start. Use an authorized account and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(e:React.FormEvent){
    e.preventDefault();setError('');const supabase=getSupabaseBrowserClient();if(!supabase)return;
    setBusy(true);
    try{const {error}=await supabase.auth.verifyOtp({email,token:token.trim(),type:'email'});if(error)throw error;window.location.assign(destination());}
    catch{setError('Invalid or expired sign-in code. Request another code.');}finally{setBusy(false);}
  }
  return (
    <main className="login-page">
      <div className="panel login-panel">
        <h1>CivicProof — sign in</h1>
        <p className="microcopy">
          সাইন ইন · Authorized demonstration accounts only. Reviewer and administrator accounts are
          provisioned individually by the team; self-registration into privileged roles is not possible.
        </p>
        {!configured ? (
          <div className="notice">
            <strong>Not configured.</strong> This deployment has not enabled a configured review workflow, so
            authenticated review workflows are disabled. The public synthetic demonstration continues
            without any database. This is stated honestly — there is no demo login and no mock
            dashboard here.
          </div>
        ) : sent ? (
          <div className="notice">
            Check <strong>{email}</strong> for the sign-in link or one-time code.
            <form onSubmit={verifyCode} className="form-content">
              <label>One-time code<input inputMode="numeric" autoComplete="one-time-code" value={token} onChange={e=>setToken(e.target.value)} maxLength={10} required /></label>
              <button className="button primary" type="submit" disabled={busy || token.trim().length<6}>Verify code</button>
            </form>
            <button className="button" onClick={()=>{setSent(false);setToken('');}}>Use another email or resend</button>
          </div>
        ) : (
          <form onSubmit={requestCode} className="form-content">
            <label>
              Authorized email
              <input
                type="email"
                required
                maxLength={120}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.org"
              />
            </label>
            <button className="button primary" type="submit" disabled={busy || !email.includes('@')}>
              Send one-time code
            </button>
          </form>
        )}
        {error && <p className="error-text">{error}</p>}
        <p className="microcopy">
          <Link href="/">← Back to the public demonstration</Link>
        </p>
      </div>
    </main>
  );
}
