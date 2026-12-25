import Link from 'next/link';
import { evidenceIndex, registryStats, rules, sources } from '@/lib/civic/engine.mjs';
import { FEE_REFERENCE, OFFICIAL_SERVICE_LINKS } from '@/lib/civic/service-transparency.mjs';
import styles from './transparency.module.css';

export const metadata = { title: 'Public service transparency | CivicProof AI' };

type Evidence = { evidenceId:string; sourceId:string; ruleIds:string[]; originalPassage:string; clauseReference:string; retrievedAt:string; reviewStatus:string };
type Source = { id:string; title:string; url:string; accessStatus:string };
type Rule = { id:string; title:string; bn:string; review:string };
export default function TransparencyPage() {
  const entries = evidenceIndex() as Evidence[];
  const stats = registryStats();
  const sourceList = sources as Source[];
  const ruleList = rules as Rule[];
  return <main className={styles.main}>
    <Link className={styles.back} href="/">← CivicProof workspace / নাগরিক কর্মক্ষেত্র</Link>
    <header className={styles.header}>
      <p className={styles.kicker}>CivicProof AI · Public reference</p>
      <h1>সরকারি সেবার স্বচ্ছতা <span>Public service transparency</span></h1>
      <p>Passport preparation, official fees, evidence provenance and grievance pathways. No private citizen records. Not an official government service or an eligibility decision.</p>
    </header>
    <section aria-label="Registry coverage" className={styles.stats}>
      {[['Registered sources',stats.registered],['Clause records',stats.evidenceRecords],['Draft rules',stats.draftMappings],['Specialist-reviewed rules',stats.specialistReviewed]].map(([label,value])=><div key={label}><strong>{value}</strong><span>{label}</span></div>)}
    </section>
    <section className={styles.panel} aria-labelledby="fees">
      <h2 id="fees">Published domestic passport fees · সরকারি ফি</h2>
      <p>Standard e-Passport options, BDT including 15% VAT. Official-domain indexed reference checked {FEE_REFERENCE.checkedAt}; published page update {FEE_REFERENCE.publishedUpdate}. Direct page extraction was unavailable during review. Not a live fee API. Overseas missions and special categories are excluded; confirm on the official portal before paying.</p>
      <div className={styles.tablewrap}><table><caption>Published options — not a personal quote</caption><thead><tr><th scope="col">Pages / validity</th><th scope="col">Regular</th><th scope="col">Express</th><th scope="col">Super express</th></tr></thead><tbody>{FEE_REFERENCE.rows.map(r=><tr key={r.pages+'-'+r.years}><th scope="row">{r.pages} / {r.years} years</th>{[r.regular,r.express,r.superExpress].map((fee,i)=><td key={i}>৳{fee.toLocaleString('en-US')}</td>)}</tr>)}</tbody></table></div>
      <p><a href={FEE_REFERENCE.url} target="_blank" rel="noopener noreferrer">Verify the published fee and payment instructions ↗</a></p>
    </section>
    <section className={styles.panel} aria-labelledby="pathways">
      <h2 id="pathways">Official service pathways · সরকারি লিংক</h2>
      <ul className={styles.links}>{OFFICIAL_SERVICE_LINKS.map(link=><li key={link.url}><a href={link.url} target="_blank" rel="noopener noreferrer">{link.title} / {link.bn} ↗</a></li>)}</ul>
      <p>For an unexpected request, ask for the published instruction and official receipt. CivicProof never submits a complaint or determines wrongdoing. No government integration is claimed.</p>
    </section>
    <section className={styles.panel} aria-labelledby="graph">
      <h2 id="graph">Evidence relationship explorer · প্রমাণের সংযোগ</h2>
      <p>Expand each source to inspect the actual registry-passage-rule links. This is a navigable relationship view, not a graph database or proof of validated policy. It contains no fabricated edges, citizen records or public-spending analytics.</p>
      <div className={styles.graph}>{sourceList.map(source=>{
        const passages=entries.filter(entry=>entry.sourceId===source.id);
        return <details key={source.id} className={styles.node}>
          <summary><strong>{source.id} · {source.title}</strong><span>{source.accessStatus} · {passages.length} passage(s)</span></summary>
          <p><a href={source.url} target="_blank" rel="noopener noreferrer">Official source ↗</a></p>
          {passages.length===0?<p>No passage indexed; no claim is supported by this node.</p>:passages.map(entry=><details key={entry.evidenceId} className={styles.edge}>
            <summary>{entry.evidenceId} · {entry.clauseReference} · {entry.reviewStatus}</summary>
            <blockquote lang="">{entry.originalPassage}</blockquote>
            <p>Retrieved {entry.retrievedAt} · review {entry.reviewStatus}</p>
            <ul>{entry.ruleIds.map(id=>{const rule=ruleList.find(r=>r.id===id);return <li key={id}>{id} · {rule?.title || 'Unmapped'} · {rule?.review || 'Review pending'}</li>;})}</ul>
            {!entry.ruleIds.length&&<p>Informational source; no executable rule mapping.</p>}
          </details>)}
        </details>;
      })}</div>
    </section>
    <footer>Independent synthetic prototype. No public spending records, real citizen outcomes, government partnership, or corruption-reduction claim. <Link href="/sources">Original source registry</Link>.</footer>
  </main>;
}
