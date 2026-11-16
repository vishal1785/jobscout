import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { hourlyUSD, sideWork, freelanceLists } from '../src/freelance.ts';
import { buildReport } from '../src/report.ts';
import { todaysPicks } from '../src/picks.ts';
import { jobVerdict } from '../src/verdict.ts';

const profile = JSON.parse(readFileSync(new URL('../profile.json', import.meta.url), 'utf8'));
const now = Date.now();
const job = {
  id: 'side:1', company: 'Example', source: 'Himalayas', title: 'Senior Full Stack Engineer',
  location: 'India', url: 'https://example.com/job', postedAt: new Date(now).toISOString(),
  employmentType: 'Part Time', description: 'Build React and Python services.', salary: '50-70 USD hourly',
  tags: [], score: 80, eligibility: 'india', eligibilityWhy: 'India', matched: ['react'], gaps: [], reasons: [],
};

test('hourly pay requires a USD hourly offer and preserves both ends of the range', () => {
  for (const [salary, want] of [
    ['$50-$70/hour', { min: 50, max: 70 }], ['USD 45 to 60 per hour', { min: 45, max: 60 }],
    ['50-70 USD hourly', { min: 50, max: 70 }], ['$50/hr', { min: 50, max: 50 }],
    ['$40/hr - $60/hr', { min: 40, max: 60 }],
    ['40 USD/hr - 60 USD/hr', { min: 40, max: 60 }],
    ['US$50 an hour', { min: 50, max: 50 }], ['CAD $70/hour', null], ['50-70 EUR hourly', null],
    ['$70/hour CAD', null], ['$70 per hour (CAD)', null],
    ['$100,000 annually', null], ['$500 per project', null], ['50-70 hourly', null],
  ]) assert.deepEqual(hourlyUSD({ salary, description: '' }), want, salary);
  assert.deepEqual(hourlyUSD({ description: 'We raised $50 million. Pay: $45-$65 per hour.' }), { min: 45, max: 65 });
  assert.equal(hourlyUSD({ description: 'Our clients save $50/hour with our software.' }), null);
  assert.deepEqual(hourlyUSD({ description: 'All contractors are paid $20/hour.' }), { min: 20, max: 20 });
});

test('side work needs explicit evidence and rejects full-time commitments and office work', () => {
  assert.equal(sideWork(job, profile)?.kind, 'Part-time');
  assert.equal(sideWork({ ...job, employmentType: 'Contractor' }, profile), null);
  assert.equal(sideWork({ ...job, employmentType: 'Contractor', description: 'Commitment: 10-20 hours per week.' }, profile)?.hours, '10-20 hours/week');
  assert.equal(sideWork({ ...job, employmentType: undefined, source: 'WeWorkRemotely', description: 'This is a part-time role. Pay: $60/hour.' }, profile)?.kind, 'Part-time');
  for (const change of [
    { employmentType: 'Full Time' }, { description: 'Commitment: 40 hours/week.' },
    { location: 'Pune (Hybrid)' }, { description: 'This is an on-site role in Pune.' },
    { employmentType: undefined, description: 'Collaborate with freelancers and part-time colleagues.' },
    { employmentType: 'Contractor', description: 'Full-time contract, flexible hours.' },
    { employmentType: 'Freelance', description: 'You will work full-time.' },
    { employmentType: undefined, description: 'This is not a part-time role.' },
  ]) assert.equal(sideWork({ ...job, ...change }, profile), null, JSON.stringify(change));
});

test('the freelance lists enforce geography, fit, pay and blocks while retaining unknown rates separately', () => {
  const variants = [job,
    { ...job, id: 'low', salary: '$20-$35/hour' },
    { ...job, id: 'low-text', salary: undefined, description: 'All contractors are paid $20/hour.' },
    { ...job, id: 'unknown', salary: undefined },
    { ...job, id: 'restricted', eligibility: 'restricted', location: 'Germany' },
    { ...job, id: 'unclear', eligibility: 'unclear' },
    { ...job, id: 'blocked', formBlock: 'US work authorization' },
    { ...job, id: 'fit', score: 0 },
  ];
  const lists = freelanceLists(variants, profile);
  assert.deepEqual(lists.target.map(j => j.id), ['side:1']);
  assert.deepEqual(lists.unknown.map(j => j.id), ['unknown']);
  assert.equal(jobVerdict(job, profile).pay, 'strong');
  assert.match(jobVerdict(job, profile).payText, /hour/);
  assert.doesNotMatch(jobVerdict(job, profile).payText, /annual/i);
});

test('bare Asia stays eligible for side work without admitting other friendly regions', () => {
  const asia = { ...job, location: 'Asia', eligibility: 'friendly' };
  assert.deepEqual(freelanceLists([asia], profile).target.map(j => j.id), ['side:1']);
  assert.equal(freelanceLists([{ ...asia, location: 'Remote', eligibilityWhy: 'mentions Europe' }], profile).target.length, 0);
});

test('short weekly-hour notation and open-ended minimums still enforce the cap', () => {
  for (const description of ['Commitment: 30h/week.', 'Commitment: 20+ hours/week.', 'Commitment: 30 hours weekly.']) {
    assert.equal(sideWork({ ...job, description }, profile), null, description);
  }
});

test('freelance picks and the report expose target and unknown-rate jobs with working triage markup', () => {
  const unknown = { ...job, id: 'side:2', company: 'Unknown Rate', salary: undefined };
  const seen = { [job.id]: new Date(now).toISOString(), [unknown.id]: new Date(now).toISOString() };
  const picks = todaysPicks([job, unknown], seen, profile, now);
  assert.deepEqual(picks.freelance.map(j => j.id), ['side:1', 'side:2']);
  const html = buildReport([job, unknown], new Set(), profile, { fetched: 2, newCount: 2, packs: 0 }, new Map(), seen);
  const section = html.match(/<details class="sec" id="freelance"[\s\S]*?(?=<details class="sec"|<\/main>)/)?.[0];
  assert.ok(section);
  assert.match(section, /Around \$50\/hour or above/);
  assert.match(section, /Rate to confirm/);
  assert.match(section, /Unknown Rate/);
  assert.match(section, /data-status="applied"/);
  assert.match(section, /data-status="dismissed"/);
  assert.match(html, /href="#freelance"/);
  for (const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Script(script[1]);
});
