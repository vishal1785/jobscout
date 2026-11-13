import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { advanceMark, trackerEntries, followUpDue, jobSnapshot, jobKey } from '../src/tracker.js';
import { jobVerdict } from '../src/verdict.ts';
import { applicationDrafts } from '../src/answers.ts';
import { buildReport } from '../src/report.ts';
import { buildPack } from '../src/tailor.ts';

const profile = JSON.parse(readFileSync(new URL('../profile.json', import.meta.url), 'utf8'));
const appliedAt = '2026-11-01T02:00:00.000Z';
const dueAt = Date.parse('2026-11-08T02:00:00.000Z');
const job = {
  id: 'fixture:1', source: 'Fixture', company: 'Example', title: 'Senior Software Engineer',
  location: 'Worldwide', url: 'https://example.com/jobs/1', postedAt: appliedAt,
  description: 'Build React and TypeScript services with Python and AWS.', tags: [],
  score: 85, eligibility: 'worldwide', eligibilityWhy: 'Worldwide',
  matched: ['react', 'typescript', 'python', 'aws'], gaps: [], reasons: [],
};
const snapshot = { company: job.company, title: job.title, source: job.source, url: job.url, location: job.location };

test('long source metadata fits the saved snapshot while preserving the existing key', () => {
  const long = { ...job, company: 'A'.repeat(900), title: 'B'.repeat(1500), location: 'India, '.repeat(200) };
  const saved = jobSnapshot(long);
  assert.equal(jobKey(saved), jobKey(long));
  assert.ok(saved.location.length <= 500);
  assert.ok(saved.title.length <= 1000);
});

test('applied marks retain the posting and original dates through retries and progress', () => {
  let mark = advanceMark(null, 'applied', snapshot, appliedAt);
  mark = advanceMark(mark, 'applied', snapshot, '2026-11-02T02:00:00.000Z');
  assert.equal(mark.appliedAt, appliedAt);
  assert.deepEqual(mark.job, snapshot);
  mark = advanceMark(mark, 'followed-up', null, '2026-11-09T02:00:00.000Z');
  const followedUpAt = mark.followedUpAt;
  mark = advanceMark(mark, 'followed-up', null, '2026-11-10T02:00:00.000Z');
  assert.equal(mark.followedUpAt, followedUpAt);
  mark = advanceMark(mark, 'interview', null, '2026-11-11T02:00:00.000Z');
  assert.throws(() => advanceMark(mark, 'dismissed', null, '2026-11-12T03:00:00.000Z'));
  assert.equal(mark.status, 'interview');
  mark = advanceMark(mark, 'applied', snapshot, '2026-11-12T02:00:00.000Z');
  assert.equal(mark.status, 'interview');
  assert.equal(mark.appliedAt, appliedAt);
  assert.equal(mark.followedUpAt, followedUpAt);
});

test('one follow-up becomes due at seven days and stops after contact or a response', () => {
  const legacy = { status: 'applied', at: appliedAt };
  assert.equal(followUpDue(legacy, dueAt - 1), false);
  assert.equal(followUpDue(legacy, dueAt), true);
  for (const status of ['replied', 'interview', 'rejected', 'dismissed']) {
    assert.equal(followUpDue({ ...legacy, status }, dueAt), false);
  }
  assert.equal(followUpDue({ ...legacy, followedUpAt: appliedAt }, dueAt), false);
  assert.equal(followUpDue({ status: 'applied', at: 'broken' }, dueAt), false);
});

test('closed postings and older marks remain in the tracker', () => {
  const entries = trackerEntries({
    'example|senior software engineer': { status: 'applied', at: appliedAt, job: snapshot },
    'old company|old role': { status: 'applied', at: appliedAt },
  });
  assert.equal(entries.length, 2);
  assert.equal(entries.find(e => e.key.startsWith('example|')).job.url, job.url);
  assert.equal(entries.find(e => e.key.startsWith('old company|')).job.title, 'old role');
});

test('enriching an old mark keeps its application date and response', () => {
  const old = { status: 'interview', at: appliedAt, appliedAt };
  const mark = advanceMark(old, 'enrich', snapshot, '2026-11-12T02:00:00.000Z');
  assert.deepEqual(mark, { ...old, job: snapshot });
  assert.equal(advanceMark(null, 'enrich', snapshot, appliedAt), null);
  assert.throws(() => advanceMark(null, 'replied', null, appliedAt));
});

test('verdicts distinguish fit, eligibility uncertainty, and the upper salary figure', () => {
  assert.equal(jobVerdict(job, profile).label, 'APPLY');
  assert.equal(jobVerdict({ ...job, eligibility: 'unclear' }, profile).label, 'MAYBE');
  assert.equal(jobVerdict({ ...job, eligibility: 'friendly' }, profile).label, 'MAYBE');
  assert.equal(jobVerdict({ ...job, eligibility: 'restricted' }, profile).label, 'SKIP');
  assert.equal(jobVerdict({ ...job, formBlock: 'US authorization' }, profile).label, 'SKIP');
  assert.equal(jobVerdict({ ...job, score: 20 }, profile).label, 'SKIP');
  assert.equal(jobVerdict({ ...job, salary: 'USD $50,000 - $60,000 annually' }, profile).pay, 'weak');
  assert.equal(jobVerdict({ ...job, salary: 'USD $90,000 - $100,000 annually' }, profile).pay, 'strong');
  assert.equal(jobVerdict(job, profile).pay, 'unclear');
  assert.equal(jobVerdict({ ...job, salary: 'USD 70k - 100k' }, profile).pay, 'strong');
  assert.equal(jobVerdict({ ...job, salary: '$70k - 100k' }, profile).pay, 'strong');
});

test('non-USD, hourly pay and business figures leave annual USD pay unclear', () => {
  for (const salary of ['CAD $100,000 annually', 'AUD $130,000', 'C$100,000 annually', 'A$130,000', '$50 per hour', '$90,000 per month', '$100,000 / mo', '180000-240000 AED', '$180,000 AED', '180000-240000 aed', 'USD $25,000 per quarter']) {
    assert.equal(jobVerdict({ ...job, salary }, profile).pay, 'unclear', salary);
  }
  assert.equal(jobVerdict({ ...job, description: 'We raised $100,000 and serve 5,000 customers.' }, profile).pay, 'unclear');
});

test('drafts contain verified skills, a 3-4 line summary, and a message below 400 characters', () => {
  const drafts = applicationDrafts(job, profile);
  assert.ok(drafts.summary.split('\n').length >= 3 && drafts.summary.split('\n').length <= 4);
  assert.match(drafts.summary, /React/);
  assert.match(drafts.message, /Example/);
  assert.ok(drafts.message.length < 400);
  assert.equal(new URL(drafts.searchUrl).hostname, 'www.linkedin.com');
  const long = applicationDrafts({ ...job, company: 'A'.repeat(300), title: 'B'.repeat(400) }, profile);
  assert.ok(long.message.length < 400);
  const extra = applicationDrafts({ ...job, company: 'A'.repeat(300), title: 'B'.repeat(400), matched: ['x'.repeat(500)] }, profile);
  assert.ok(extra.message.length < 400);
  const pack = buildPack(job, profile);
  assert.match(pack, /## CV summary/);
  assert.match(pack, /## Hiring-manager message/);
});

test('the rendered report includes closed and legacy applications, verdicts, and safe links', () => {
  const marks = {
    'example|senior software engineer': { status: 'applied', at: appliedAt, job: snapshot },
    'old|closed': { status: 'applied', at: appliedAt },
  };
  const html = buildReport([job], new Set(), profile, { fetched: 1, newCount: 0, packs: 0 }, new Map(), {}, [], trackerEntries(marks));
  assert.match(html, /Follow up/);
  assert.match(html, /Followed up/);
  assert.match(html, /Interview/);
  assert.match(html, /old/);
  assert.match(html, /APPLY/);
  assert.match(html, /data-job=/);
  assert.match(html, /href="https:\/\/www.linkedin.com\/search\/results\/people\/[^\"]+"[^>]*>Find hiring manager/);
  new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  const malicious = trackerEntries({ 'x|y': { status: 'applied', at: appliedAt, job: { company: '<img>', title: 'x</script>', url: 'javascript:alert(1)', source: 'x' } } });
  const unsafe = buildReport([], new Set(), profile, {}, new Map(), {}, [], malicious);
  assert.doesNotMatch(unsafe, /href="javascript:/);
  assert.match(unsafe, /&lt;img&gt;/);
});

test('source warnings report a rate limit and keep partial result counts', () => {
  const stats = { fetched: 20, newCount: 0, packs: 0, health: [
    { name: 'Himalayas', count: 20, board: false, warning: '429 Too Many Requests. Showing completed pages.' },
  ] };
  const html = buildReport([], new Set(), profile, stats);
  assert.match(html, /Himalayas returned 20 jobs/);
  assert.match(html, /429 Too Many Requests/);
  assert.doesNotMatch(html, /site has probably changed/);
});
