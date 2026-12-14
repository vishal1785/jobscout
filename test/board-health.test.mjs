import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boardsToRead, updateBoardHealth, unavailableBoards, isUnavailableApplication } from '../src/board-health.ts';
import { fetchAll } from '../src/sources.ts';
import { resolveDirectLinks } from '../src/direct.ts';
import { buildReport } from '../src/report.ts';
import { resolveCompanies } from '../src/companies.ts';

const now = Date.parse('2026-12-04T02:00:00Z');
const missing = { ats: 'ashby', token: 'example-missing', label: 'Example Missing' };
const good = { ats: 'greenhouse', token: 'example-working', label: 'Example Working' };

test('404 and 410 boards are retained, paused for a week, and retried at the boundary', () => {
  const health = {};
  updateBoardHealth(health, [{ board: true, boardKey: 'ashby:example-missing', status: 404, error: '404 Not Found' }], now);
  assert.deepEqual(boardsToRead([missing, good], health, now), [good]);
  assert.deepEqual(boardsToRead([missing, good], health, now + 7 * 86400000 - 1), [good]);
  assert.deepEqual(boardsToRead([missing, good], health, now + 7 * 86400000), [missing, good]);
  assert.equal(health['ashby:example-missing'].status, 404);
  updateBoardHealth(health, [{ board: true, boardKey: 'greenhouse:example-working', status: 410, error: '410 Gone' }], now);
  assert.deepEqual(boardsToRead([missing, good], health, now), []);
  updateBoardHealth(health, [{ board: true, boardKey: 'ashby:example-missing', count: 0 }], now + 7 * 86400000);
  assert.equal(health['ashby:example-missing'], undefined);
});

test('temporary failures are not paused and missing boards have actionable manual links with IST retry dates', async () => {
  const health = {};
  for (const status of [429, 500, 503]) updateBoardHealth(health, [{ board: true, boardKey: 'ashby:example-missing', status, error: String(status) }], now);
  assert.deepEqual(boardsToRead([missing], health, now), [missing]);
  updateBoardHealth(health, [{ board: true, boardKey: 'ashby:example-missing', status: 404, error: '404 Not Found' }], now);
  const { boards } = await resolveCompanies([{ name: 'Example Missing', board: 'ashby:example-missing', careers: 'https://example.com/careers' }]);
  const manual = unavailableBoards(boards, health, now);
  assert.equal(manual[0].careers, 'https://example.com/careers');
  assert.match(manual[0].why, /404/);
  assert.match(manual[0].why, /11 Dec 2026, 07:30 IST/);
  assert.match(unavailableBoards([missing], health, now)[0].careers, /jobs\.ashbyhq\.com\/example-missing/);
  const profile = JSON.parse(readFileSync(new URL('../profile.json', import.meta.url)));
  const html = buildReport([], new Set(), profile, { fetched: 0, newCount: 0, packs: 0, health: [
    { name: 'ashby:Example Missing', board: true, boardKey: 'ashby:example-missing', status: 404, count: 0, error: '404 Not Found' },
    { name: 'greenhouse:Example Working', board: true, status: 503, count: 0, error: '503 Unavailable' },
  ] }, new Map(), {}, manual);
  const warning = html.match(/<p class="warn">([\s\S]*?)<\/p>/)?.[1];
  assert.doesNotMatch(warning, /Example Missing/);
  assert.match(warning, /Example Working/);
  assert.match(html, /Check by hand/);
  assert.match(html, /https:\/\/example\.com\/careers/);
});

test('an unavailable cached board cannot supply a direct application link', async () => {
  const cache = { example: { checked: new Date().toISOString(), board: { ats: 'ashby', token: 'example-missing' } } };
  const job = { company: 'Example', title: 'Senior Engineer', score: 90, source: 'Fixture', url: 'https://example.com/job' };
  await resolveDirectLinks([job], cache, { minScore: 55, maxProbes: 0, unavailable: new Set(['ashby:example-missing']) }, () => {});
  assert.equal(job.directUrl, undefined);
  assert.equal(cache.example, undefined);
});

test('an unavailable source-supplied application link is removed before the direct-link early return', async () => {
  const job = { company: 'Example', title: 'Senior Engineer', score: 90, source: 'RemoteOK',
    url: 'https://remoteok.com/remote-jobs/123', directUrl: 'https://jobs.ashbyhq.com/example-missing/job-id' };
  await resolveDirectLinks([job], {}, { minScore: 55, maxProbes: 0, unavailable: new Set(['ashby:example-missing']) }, () => {});
  assert.equal(job.directUrl, undefined);
});

test('paused application URLs match their exact board and host', () => {
  const paused = new Set(['ashby:example-missing', 'greenhouse:closed', 'lever-eu:closed', 'smartrecruiters:Closed']);
  for (const url of ['https://jobs.ashbyhq.com/example-missing/id', 'https://job-boards.greenhouse.io/closed/jobs/123',
    'https://jobs.eu.lever.co/closed/id/apply', 'https://jobs.smartrecruiters.com/Closed/123']) {
    assert.equal(isUnavailableApplication(url, paused), true, url);
  }
  for (const url of ['https://jobs.ashbyhq.com/example-missing-extra/id', 'https://jobs.ashbyhq.com.evil.test/example-missing/id',
    'https://example.com/job', 'invalid', undefined]) assert.equal(isUnavailableApplication(url, paused), false, url);
});

test('verified replacement boards retire the old address without leaving a manual warning', () => {
  const health = {'ashby:example-missing':{status:404,checkedAt:new Date(now).toISOString(),retryAt:new Date(now).toISOString(),replacement:'greenhouse:example-working'}};
  assert.deepEqual(boardsToRead([missing,good],health,now+8*86400000),[good]);
  assert.deepEqual(unavailableBoards([missing,good],health,now),[]);
});

test('source failures retain HTTP status and board identity without leaking labels into cloud logs', async t => {
  const realFetch = globalThis.fetch;
  const previousCI = process.env.CI;
  globalThis.fetch = async url => new URL(String(url)).hostname === 'api.ashbyhq.com'
    ? new Response('', { status: 404, statusText: 'Not Found' }) : new Response('', { status: 503, statusText: 'Unavailable' });
  process.env.CI = 'true';
  t.after(() => { globalThis.fetch = realFetch; if (previousCI === undefined) delete process.env.CI; else process.env.CI = previousCI; });
  const logs = [], health = [];
  await fetchAll([missing], line => logs.push(line), health);
  const failed = health.find(h => h.board);
  assert.equal(failed.status, 404);
  assert.equal(failed.boardKey, 'ashby:example-missing');
  assert.doesNotMatch(logs.join('\n'), /Example Missing|example-missing/);
});
