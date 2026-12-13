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
export const APP_VERSION = '2.6.2';
export const CANONICAL_URL = 'https://civic-ten-nu.vercel.app/';
export const REPOSITORY_URL = 'https://github.com/Shamimhasan8/CivicProof_AI';

const buildSha = process.env.NEXT_PUBLIC_GIT_COMMIT_SHA || '';
export const COMMIT_SHA = buildSha && buildSha !== 'unavailable' ? buildSha.slice(0, 7) : '';

export function releaseLabel() {
  return COMMIT_SHA ? 'v' + APP_VERSION + ' · ' + COMMIT_SHA : 'v' + APP_VERSION;
}

export function sourceTreeUrl() {
  return COMMIT_SHA ? REPOSITORY_URL + '/tree/' + COMMIT_SHA : REPOSITORY_URL;
}
