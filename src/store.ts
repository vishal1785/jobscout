/**
 * Where state lives.
 *
 * On a laptop: plain files under data/ and out/.
 * On GitHub Actions there is no disk worth keeping, so state goes to the
 * deployment's /api/store, which writes it to the KV using credentials that
 * only Vercel holds. The repo is public, so generated data never goes in git.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { jobKey, jobSnapshot, type Marks } from './tracker.js';
import type { Job } from './sources.ts';

const site = (process.env.JOBSCOUT_SITE ?? '').replace(/\/+$/, '');
const publishKey = process.env.PUBLISH_KEY ?? '';

/** GitHub Actions sets CI. Anywhere else it is always local files. */
export const inCloud = () => Boolean(process.env.CI);

/** A cloud run that cannot store anything is a failure, so say which secret is missing. */
export function assertCloudConfig(): void {
  if (!inCloud()) return;
  const missing = [
    !/^https?:\/\//i.test(site) && 'JOBSCOUT_SITE',
    !publishKey && 'PUBLISH_KEY',
  ].filter(Boolean);
  if (missing.length) throw new Error(`missing GitHub secret: ${missing.join(', ')}`);
}

async function remote(key: string, body?: string): Promise<any> {
  const res = await fetch(`${site}/api/store?key=${encodeURIComponent(key)}`, {
    method: body === undefined ? 'GET' : 'POST',
    // a header, not the query string, so the key stays out of access logs
    headers: { authorization: `Bearer ${publishKey}`, ...(body === undefined ? {} : { 'content-type': 'text/plain' }) },
    body,
  });
  if (!res.ok) {
    throw new Error(`store ${body === undefined ? 'read' : 'write'} of ${key}: http ${res.status} ${(await res.text()).slice(0, 120)}`);
  }
  return res.json();
}

export const KEYS = {
  state: 'jobscout:state',             // ids already shown, so "new" really means new
  report: 'jobscout:report',           // the rendered page
  boards: 'jobscout:watchlist',        // company boards found by running, kept out of git
  boardCache: 'jobscout:board-cache',  // which companies were already looked up
  boardHealth: 'jobscout:board-health', // missing board addresses and when to retry
  himalayas: 'jobscout:himalayas-cache', // daily feed reused by later runs
};

/** Read JSON from the store in the cloud, from a file locally. */
export async function load<T>(key: string, file: string, fallback: T): Promise<T> {
  if (!inCloud()) return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : fallback;
  try {
    const { result } = await remote(key);
    return result ? (JSON.parse(result) as T) : fallback;
  } catch (err: any) {
    // an unreachable store degrades a run to "everything is new", it does not stop it
    console.log(`  could not read ${key} (${err.message}) - continuing without it`);
    return fallback;
  }
}

export type { Marks } from './tracker.js';

/**
 * His "applied" / "not interested" marks, keyed by jobKey: from /api/triage in
 * the cloud (a Redis hash the report page writes to), from a file locally. If
 * they cannot be read the run carries on with nothing hidden, rather than fail.
 */
export async function loadMarks(file: string): Promise<Marks> {
  if (!inCloud()) return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Marks) : {};
  try {
    const res = await fetch(`${site}/api/triage`, { headers: { authorization: `Bearer ${publishKey}` } });
    if (!res.ok) throw new Error(`http ${res.status}`);
    return ((await res.json()).result ?? {}) as Marks;
  } catch (err: any) {
    console.log(`  could not read your marks (${err.message}) - nothing hidden this run`);
    return {};
  }
}

/** Fill older marks while a posting is still available, preserving its dates. */
export async function saveMarkSnapshots(file: string, marks: Marks, jobs: Job[]): Promise<void> {
  const missing = jobs.filter((job) => marks[jobKey(job)] && !marks[jobKey(job)].job);
  if (!missing.length) return;
  for (const job of missing) {
    const key = jobKey(job);
    const snapshot = jobSnapshot(job);
    if (inCloud()) {
      const res = await fetch(`${site}/api/triage`, {
        method: 'POST', headers: { authorization: `Bearer ${publishKey}`, 'content-type': 'text/plain' },
        body: JSON.stringify({ key, status: 'enrich', job: snapshot }),
      });
      if (!res.ok) throw new Error(`could not save application details: http ${res.status}`);
      const { mark } = await res.json();
      if (mark) marks[key] = mark;
      else delete marks[key]; // Undo may have arrived since the marks were loaded.
    } else marks[key] = { ...marks[key], job: snapshot };
  }
  if (!inCloud()) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(marks), 'utf8');
  }
}

/** Write to the store in the cloud, to a file locally. */
export async function save(key: string, file: string, value: string): Promise<void> {
  if (inCloud()) {
    await remote(key, value);
    return;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, value, 'utf8');
}
