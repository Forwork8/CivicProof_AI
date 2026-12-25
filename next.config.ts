import type { NextConfig } from "next";

const githubOwner = process.env.VERCEL_GIT_REPO_OWNER;
const githubRepo = process.env.VERCEL_GIT_REPO_SLUG;
const githubSlug = githubOwner && githubRepo && /^[A-Za-z0-9_.-]+$/.test(githubOwner) && /^[A-Za-z0-9_.-]+$/.test(githubRepo)
  ? githubOwner + "/" + githubRepo : "";
const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || "";

const nextConfig: NextConfig = {
  async headers() {
    return [{source:"/:path*",headers:[
      {key:"X-Content-Type-Options",value:"nosniff"},
      {key:"X-Frame-Options",value:"DENY"},
      {key:"Referrer-Policy",value:"no-referrer"},
      {key:"Permissions-Policy",value:"camera=(), geolocation=(), microphone=(self)"},
    ]},
    ...['/account/:path*','/admin/:path*','/review/:path*','/api/cases/:path*','/api/admin/:path*','/api/review/:path*','/auth/callback'].map(source=>({source,headers:[{key:"Cache-Control",value:"no-store"}]}))];
  },
  env: {
    // Expose the deploying Git commit (provided by Vercel at build time) as
    // non-sensitive public release metadata. No secrets belong here.
    NEXT_PUBLIC_GIT_REPO_SLUG: githubSlug || process.env.NEXT_PUBLIC_GIT_REPO_SLUG || "",
    NEXT_PUBLIC_PROJECT_PRODUCTION_HOST: productionHost || process.env.NEXT_PUBLIC_PROJECT_PRODUCTION_HOST || "",
    NEXT_PUBLIC_GIT_COMMIT_SHA:
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.NEXT_PUBLIC_GIT_COMMIT_SHA ||
      "unavailable",
  },
};

export default nextConfig;
