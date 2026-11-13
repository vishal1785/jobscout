/**
 * Saved applications outlive their postings. This module is plain JavaScript
 * so the Vercel handler and the report generator use the same transitions.
 * @typedef {{company: string, title: string, url: string, source: string, location?: string}} SavedJob
 * @typedef {{status: 'applied'|'dismissed'|'replied'|'interview'|'rejected', at: string,
 *   appliedAt?: string, followedUpAt?: string, updatedAt?: string, job?: SavedJob}} Mark
 * @typedef {Record<string, Mark>} Marks
 */

export const jobKey = (job) =>
  `${job.company}|${job.title}`.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 240);

export const STATUS_LABELS = {
  applied: 'Applied', dismissed: 'Not interested', replied: 'Replied',
  interview: 'Interview', rejected: 'Rejected',
};

/** Keep just the details needed to recognize and revisit an application. */
export function jobSnapshot(job) {
  const url = [job.directUrl, job.url].find((u) => typeof u === 'string' && u.length <= 2048 && /^https?:\/\//i.test(u)) ?? '';
  return {
    company: job.company.slice(0, 500), title: job.title.slice(0, 1000), url,
    source: String(job.source ?? '').slice(0, 160), location: String(job.location ?? '').slice(0, 500),
  };
}

/** Retries preserve the application date and the first follow-up date. */
export function advanceMark(previous, action, snapshot, now = new Date().toISOString()) {
  if (action === 'enrich') {
    if (!previous || previous.job || !snapshot) return previous;
    return { ...previous, job: snapshot };
  }
  if (action === 'undo') return null;
  if (action === 'applied' || action === 'dismissed') {
    if (action === 'dismissed' && previous && previous.status !== 'dismissed') {
      throw new Error('Application already recorded. Update it in Applied & hidden.');
    }
    // A second tap from an older report must preserve progress already recorded.
    if (previous && (previous.status === action || (action === 'applied' && previous.status !== 'dismissed'))) {
      return previous.job || !snapshot ? previous : { ...previous, job: snapshot };
    }
    return {
      status: action, at: now, updatedAt: now,
      ...(action === 'applied' ? { appliedAt: now } : {}),
      ...(snapshot || previous?.job ? { job: snapshot ?? previous.job } : {}),
    };
  }
  if (!previous || previous.status === 'dismissed') throw new Error('mark this job as applied first');
  const base = { ...previous, appliedAt: previous.appliedAt ?? previous.at, job: previous.job ?? snapshot };
  if (action === 'followed-up') {
    if (previous.followedUpAt) return previous;
    return { ...base, followedUpAt: now, updatedAt: now };
  }
  if (!['replied', 'interview', 'rejected'].includes(action)) throw new Error('bad action');
  return { ...base, status: action, updatedAt: now };
}

/** One follow-up after seven full days, while an application awaits a reply. */
export function followUpDue(mark, now = Date.now()) {
  return mark.status === 'applied' && !mark.followedUpAt
    && now - Date.parse(mark.appliedAt ?? mark.at) >= 7 * 86_400_000;
}

/** Older marks can still be identified from their company|title key. */
export function trackerEntries(marks, currentJobs = []) {
  const current = new Map(currentJobs.map((job) => [jobKey(job), job]));
  return Object.entries(marks)
    .filter(([, mark]) => mark && Object.hasOwn(STATUS_LABELS, mark.status))
    .map(([key, mark]) => {
      const split = key.indexOf('|');
      const fallback = {
        company: split < 0 ? key : key.slice(0, split), title: split < 0 ? 'Role details unavailable' : key.slice(split + 1),
        url: '', source: '',
      };
      return { ...mark, key, job: mark.job ?? (current.has(key) ? jobSnapshot(current.get(key)) : fallback) };
    })
    .sort((a, b) => String(b.updatedAt ?? b.at).localeCompare(String(a.updatedAt ?? a.at)));
}
