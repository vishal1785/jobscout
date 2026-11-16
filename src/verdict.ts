import { statedPayUSD, type Scored } from './score.ts';
import { sideWork, hourlyPayText } from './freelance.ts';

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

/** Require a compensation context before labelling a USD figure as salary. */
function annualPay(job: Scored): number | null {
  const salaryLines = job.description.split(/\n|(?<=[.!?])\s+/)
    .filter((line) => /\b(salary|compensation|base pay|pay range|annual pay)\b/i.test(line));
  const text = job.salary || salaryLines.join('\n');
  if (!text || /\b(C|CA|A|AU|NZ|SG|HK)\$|[\u00a3\u20ac\u20b9\u00a5\u20bd\u20a9]|\b(hour|hourly|month|monthly|week|weekly|day|daily|quarter|quarterly|fortnight|fortnightly|biweekly|bimonthly)\b|\/\s*(hr?|mo|wk)\b/i.test(text)) return null;
  const codes = text.match(/(?<![A-Za-z])[A-Za-z]{3}(?![A-Za-z])/g) ?? [];
  if (codes.some((code) => code.toUpperCase() !== 'USD' && CURRENCIES.has(code.toUpperCase()))) return null;
  // Description figures need an explicit currency. Source salary fields can
  // carry a plain USD range, as RemoteOK does.
  if (!/\$|\bUSD\b/i.test(text) && (!job.salary || !/^[\d\s,.\-\u2013\u2014]+$/.test(text))) return null;
  const normalized = text.replace(/\bUSD\s*/gi, '$')
    .replace(/(\$\s*\d[\d,.]*k?)\s*(?:-|to|\u2013|\u2014)\s*(\d[\d,.]*k?)/gi,
      (_, lower, upper) => `${lower} - $${upper}`);
  return statedPayUSD({ salary: normalized, description: '' });
}

export function jobVerdict(job: Scored, profile: any): {
  label: 'APPLY' | 'MAYBE' | 'SKIP'; reason: string;
  pay: 'strong' | 'weak' | 'unclear'; payText: string;
} {
  const work = sideWork(job, profile);
  const salary = annualPay(job);
  const target = profile.pay?.targetUSD;
  const annual = salary && target ? (salary >= target ? 'strong' : 'weak') : 'unclear';
  const annualText = annual === 'unclear' ? 'Annual USD pay unclear'
    : `USD upper figure $${salary!.toLocaleString('en-US')}, ${annual === 'strong' ? 'meets' : 'below'} your $${target.toLocaleString('en-US')} target`;
  const { pay, payText } = work ? hourlyPayText(job, profile) : { pay: annual, payText: annualText };
  const threshold = job.eligibility === 'india'
    ? profile.thresholds.india ?? profile.thresholds.worthALook : profile.thresholds.worthALook;
  if (job.formBlock || job.eligibility === 'restricted') {
    return { label: 'SKIP', reason: job.eligibilityWhy, pay, payText };
  }
  if (job.score < threshold) return { label: 'SKIP', reason: 'Fit is below your cutoff', pay, payText };
  if (job.eligibility === 'unclear' || job.eligibility === 'friendly') {
    return { label: 'MAYBE', reason: 'Confirm hiring from India', pay, payText };
  }
  if (pay === 'weak') return { label: 'MAYBE', reason: 'Listed pay is below your target', pay, payText };
  return { label: 'APPLY', reason: 'Fits your skills and listed hiring region', pay, payText };
}
