/**
 * Non-sensitive release metadata.
 *
 * The application version is maintained here. The commit identifier is
 * injected at build time from the deploying commit (VERCEL_GIT_COMMIT_SHA is
 * provided by Vercel; next.config.ts maps it to NEXT_PUBLIC_GIT_COMMIT_SHA),
 * so every deployment is traceable to an exact repository version.
 *
 * Nothing secret may ever be added to this module: these values are rendered
 * in the public UI.
 */
export const APP_VERSION = '2.7.1';
const productionHost = process.env.NEXT_PUBLIC_PROJECT_PRODUCTION_HOST || '';
// Default = the CURRENT canonical deployment. Historically this pointed at
// civic-ten-nu.vercel.app (a superseded project) — kept in sync so an
// environment without the env override still shows a truthful identity.
export const CANONICAL_URL = /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(productionHost) ? 'https://' + productionHost + '/' : 'https://civic-proof-ai-blue.vercel.app/';
const repositorySlug = process.env.NEXT_PUBLIC_GIT_REPO_SLUG || '';
// Default = this repository (moved from the original Shamimhasan8 account to
// Forwork8 — the current source of truth).
export const REPOSITORY_URL = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repositorySlug) ? 'https://github.com/' + repositorySlug : 'https://github.com/Forwork8/CivicProof_AI';

const buildSha = process.env.NEXT_PUBLIC_GIT_COMMIT_SHA || '';
const fullCommit = /^[a-f0-9]{7,40}$/i.test(buildSha) ? buildSha : '';
export const COMMIT_SHA = fullCommit.slice(0, 7);

export function releaseLabel() {
  return COMMIT_SHA ? 'v' + APP_VERSION + ' · ' + COMMIT_SHA : 'v' + APP_VERSION;
}

export function sourceTreeUrl() {
  return COMMIT_SHA ? REPOSITORY_URL + '/tree/' + fullCommit : REPOSITORY_URL;
}
