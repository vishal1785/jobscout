import type { Job } from './sources.ts';
import type { Scored } from './score.ts';

type HourlyRate = { min: number; max: number };
const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

/** Only explicit USD hourly compensation, never annual pay divided by hours. */
export function hourlyUSD(job: Pick<Job, 'salary' | 'description'>): HourlyRate | null {
  const lines = job.salary ? [job.salary] : job.description.split(/\n|(?<=[.!?])\s+/)
    .filter(line => /\b(pay|paid|paying|rate|compensation|salary|earn|budget|hourly)\b/i.test(line));
  const amount = '(\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?)';
  const usd = '(?:US\\$|USD\\s*\\$?|\\$)';
  const period = '(?:/\\s*(?:h|hrs?|hours?)|per\\s+hour|an\\s+hour|hourly)\\b';
  const repeated = new RegExp(`(?<![A-Za-z$])${usd}\\s*${amount}\\s*${period}\\s*(?:-|to)\\s*(?:${usd})?\\s*${amount}\\s*(?:USD\\s*)?${period}`, 'i');
  const repeatedSuffix = new RegExp(`(?<![\\d.,])${amount}\\s*USD\\s*${period}\\s*(?:-|to)\\s*${amount}\\s*USD\\s*${period}`, 'i');
  const prefix = new RegExp(`(?<![A-Za-z$])${usd}\\s*${amount}(?:\\s*(?:-|to)\\s*(?:${usd})?\\s*${amount})?\\s*(?:USD\\s*)?${period}`, 'i');
  const suffix = new RegExp(`(?<![\\d.,])${amount}(?:\\s*(?:-|to)\\s*${amount})?\\s*(?:USD|US\\$)\\s*${period}`, 'i');
  for (const raw of lines) {
    const line = raw.replace(/[\u2013\u2014]/g, '-');
    if (/[\u00a3\u20ac\u20b9\u00a5]|\b(?:C|CA|A|AU|NZ|SG|HK)\$/i.test(line)) continue;
    // ISO codes overlap ordinary words (ALL, TRY, TOP). Only treat a code as
    // currency beside an amount or an explicit currency declaration.
    const codes = [...line.matchAll(/\b[A-Za-z]{3}\b/g)];
    if (codes.some(m => m[0].toUpperCase() !== 'USD' && CURRENCIES.has(m[0].toUpperCase())
      && (/^\s*[:=]?\s*\$?\s*\d/.test(line.slice(m.index! + 3))
        || /\d\s*$/.test(line.slice(0, m.index))
        || /(?:\/\s*(?:h|hrs?|hours?)|\b(?:per|an)\s+hour|\bhourly)\s*[(\[]?\s*$/i.test(line.slice(0, m.index))
        || /\b(?:in|currency)\s*[:=]?\s*$/i.test(line.slice(0, m.index))))) continue;
    const match = repeated.exec(line) ?? repeatedSuffix.exec(line) ?? prefix.exec(line) ?? suffix.exec(line);
    if (!match) continue;
    const min = Number(match[1].replace(/,/g, ''));
    const max = match[2] ? Number(match[2].replace(/,/g, '')) : min;
    if (min > 0 && max >= min && max <= 2000) return { min, max };
  }
  return null;
}

/** A contract can be a 40-hour job. Require evidence it fits alongside work. */
export function sideWork(job: Job, profile: any): { kind: string; hours: string; rate: HourlyRate | null } | null {
  const type = (job.employmentType ?? '').replace(/[_-]/g, ' ');
  const heading = `${job.title} ${type}`;
  const text = `${heading}\n${job.description}`;
  if (/\bfull[ -]?time\b/i.test(heading)
    || /\b(?:full[ -]?time (?:contract|role|position|commitment|engagement|availability)|(?:work|working)\s+full[ -]?time|(?:this (?:is|role|position)|commitment|schedule)\b[^.\n]{0,40}\bfull[ -]?time)\b/i.test(job.description)
    || /\b(?:not|never)\s+(?:a\s+)?part[ -]?time\b/i.test(job.description)) return null;
  if (/\b(hybrid|on[ -]?site|in[ -]?office)\b/i.test(job.location)
    || /\b(?:this (?:is|role|position)|work|working|based)\b[^.\n]{0,25}\b(?:on[ -]?site|in[ -]?office|hybrid)\b/i.test(job.description)) return null;
  const weekly = [...text.matchAll(/\b(\d{1,2})(?:\s*(?:[-\u2013\u2014]|to)\s*(\d{1,2}))?\s*(\+)?\s*(?:hours?|hrs?|h)\s*(?:(?:\/|per|a|each)\s*(?:weeks?|wks?)|weekly)\b/gi)];
  const limit = profile.freelance?.maxWeeklyHours ?? 20;
  if (weekly.some(m => m[3] || Number(m[2] ?? m[1]) > limit)) return null;
  const part = /\bpart[ -]?time\b/i.test(heading)
    || /\b(?:this (?:is|role|position)|(?:employment|job|engagement) type|commitment|schedule)\b[^.\n]{0,40}\bpart[ -]?time\b/i.test(job.description);
  const freelance = /\bfreelance\b/i.test(heading);
  const contract = /\b(contract|contractor|contracting)\b/i.test(heading);
  if (!part && !freelance && !(contract && weekly.length)) return null;
  // These feeds list remote jobs exclusively. A board still needs an explicit
  // remote signal; an India office role belongs in the existing India section.
  const remote = /\b(remote|worldwide|anywhere|global|apac|asia)\b/i.test(job.location)
    || /\b(?:fully remote|100% remote|remote (?:role|position|work)|work from (?:home|anywhere))\b/i.test(text)
    || /^(Himalayas|Remotive|RemoteOK|WeWorkRemotely|Jobicy|WorkingNomads|RealWorkFromAnywhere)$/.test(job.source);
  if (!remote) return null;
  const m = weekly[0];
  return {
    kind: part ? 'Part-time' : freelance ? 'Freelance' : 'Part-time contract',
    hours: m ? `${m[1]}${m[2] ? '-' + m[2] : ''} hours/week` : 'Confirm weekly hours',
    rate: hourlyUSD(job),
  };
}

export function freelanceLists(jobs: Scored[], profile: any): { target: Scored[]; unknown: Scored[] } {
  const target: Scored[] = [], unknown: Scored[] = [];
  const cutoff = profile.freelance?.minScore ?? profile.thresholds.worthALook;
  const hourly = profile.freelance?.targetHourlyUSD ?? 50;
  for (const job of jobs) {
    const asia = job.eligibility === 'friendly' && /^(?:remote[\s:-]*)?asia(?:[\s:-]*remote)?$/i.test(job.location.trim());
    if (job.formBlock || (!['worldwide', 'india'].includes(job.eligibility) && !asia) || job.score < cutoff) continue;
    const work = sideWork(job, profile);
    if (!work) continue;
    if (!work.rate) unknown.push(job);
    else if (work.rate.max >= hourly) target.push(job);
  }
  const best = (a: Scored, b: Scored) => b.score - a.score || Date.parse(b.postedAt) - Date.parse(a.postedAt);
  return { target: target.sort(best), unknown: unknown.sort(best) };
}

export function hourlyPayText(job: Job, profile: any): { pay: 'strong' | 'weak' | 'unclear'; payText: string } {
  const target = profile.freelance?.targetHourlyUSD ?? 50;
  const rate = hourlyUSD(job);
  if (!rate) return { pay: 'unclear', payText: `Hourly USD rate to confirm; target $${target}/hour before fees` };
  const pay = rate.max >= target ? 'strong' : 'weak';
  const range = rate.min === rate.max ? `$${rate.min}` : `$${rate.min}-$${rate.max}`;
  return { pay, payText: `USD ${range}/hour before fees; ${rate.min >= target ? 'meets' : rate.max >= target ? 'upper rate reaches' : 'below'} your $${target}/hour target` };
}
