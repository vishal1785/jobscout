import type { SourceHealth, Watch } from './sources.ts';
import type { Unwatched } from './companies.ts';
import { istDateTime } from './time.ts';

export type BoardHealth = Record<string, { status: 404 | 410; checkedAt: string; retryAt: string; replacement?: string }>;
const WEEK = 7 * 86_400_000;
const key = (board: Watch) => `${board.ats}:${board.token}`;

export function isUnavailableApplication(link: string | undefined, unavailable?: Set<string>): boolean {
  if (!link || !unavailable?.size) return false;
  try {
    const url = new URL(link);
    let ats: Watch['ats'];
    if (url.hostname === 'jobs.ashbyhq.com') ats = 'ashby';
    else if (/^(boards|job-boards)(\.eu)?\.greenhouse\.io$/.test(url.hostname)) ats = 'greenhouse';
    else if (url.hostname === 'jobs.lever.co') ats = 'lever';
    else if (url.hostname === 'jobs.eu.lever.co') ats = 'lever-eu';
    else if (url.hostname === 'jobs.smartrecruiters.com') ats = 'smartrecruiters';
    else return false;
    const token = ats === 'greenhouse' && url.searchParams.get('for') || url.pathname.split('/').filter(Boolean)[0];
    if (!token) return false;
    return unavailable.has(`${ats}:${decodeURIComponent(token)}`);
  } catch { return false; }
}

const paused = (board: Watch, health: BoardHealth, now: number) => {
  const failure = health[key(board)];
  return failure && [404, 410].includes(failure.status) && (failure.replacement || Date.parse(failure.retryAt) > now);
};

/** Keep missing boards for a later retry rather than fetching dead URLs daily. */
export function boardsToRead(boards: Watch[], health: BoardHealth, now = Date.now()): Watch[] {
  return boards.filter(board => !paused(board, health, now));
}

export function updateBoardHealth(health: BoardHealth, results: SourceHealth[], now = Date.now()): void {
  for (const result of results) {
    if (!result.board || !result.boardKey) continue;
    if (result.status === 404 || result.status === 410) {
      health[result.boardKey] = { status: result.status, checkedAt: new Date(now).toISOString(), retryAt: new Date(now + WEEK).toISOString() };
    } else {
      // A recovered or temporarily failing board goes back through normal
      // handling; a past 404 must never suppress a new rate limit or outage.
      delete health[result.boardKey];
    }
  }
}

function boardUrl(board: Watch): string {
  const token = encodeURIComponent(board.token);
  if (board.ats === 'ashby') return `https://jobs.ashbyhq.com/${token}`;
  if (board.ats === 'greenhouse') return `https://job-boards.greenhouse.io/${token}`;
  if (board.ats === 'smartrecruiters') return `https://careers.smartrecruiters.com/${token}`;
  return `https://jobs${board.ats === 'lever-eu' ? '.eu' : ''}.lever.co/${token}`;
}

export function unavailableBoards(boards: Watch[], health: BoardHealth, now = Date.now()): Unwatched[] {
  return boards.filter(board => paused(board, health, now) && !health[key(board)].replacement).map(board => {
    const failure = health[key(board)];
    return { name: board.label ?? board.token, careers: board.careers ?? boardUrl(board),
      why: `Saved job board returned ${failure.status} (not available). Its address may have changed. Check careers by hand; automatic retry ${istDateTime(failure.retryAt)}.` };
  });
}
