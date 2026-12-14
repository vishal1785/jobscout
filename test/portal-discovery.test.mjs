import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverOpenToMeBoards, ashbyReplacement } from '../src/sources.ts';
import { buildReport } from '../src/report.ts';
import { readFileSync } from 'node:fs';

const row = (token, location = 'India - Remote') => ({ id: `ashby:${token}:job-id`, company: token,
  title: 'Senior Full Stack Engineer', locationRaw: location, url: `https://jobs.ashbyhq.com/${token}/job-id` });
test('discovery keeps India-relevant engineering boards, validates their URLs and avoids known boards', () => {
  const rows = [row('known'), row('new'), row('new'), row('us', 'United States'),
    { ...row('sales'), title: 'Account Executive' }, { ...row('evil'), url: 'https://jobs.ashbyhq.com.evil.test/evil/id' },
    { ...row('wrong'), url: 'https://jobs.ashbyhq.com/other/id' }, row('global', 'Worldwide')];
  assert.deepEqual(discoverOpenToMeBoards({jobs: rows}, new Set(['ashby:known']), 5).map(w => w.token), ['new', 'global']);
  assert.equal(discoverOpenToMeBoards({jobs: rows}, new Set(), 1).length, 1);
  assert.deepEqual(discoverOpenToMeBoards({jobs: rows}, new Set(), 0), []);
  assert.throws(() => discoverOpenToMeBoards({}, new Set()), /jobs/);
});
test('manual portals are clearly separate from fetched jobs and discovery zero is normal', () => {
  const p = JSON.parse(readFileSync(new URL('../profile.json', import.meta.url)));
  const html = buildReport([], new Set(), p, {fetched:0,newCount:0,packs:0,health:[{name:'OpenToMe',count:0,board:false,discovery:true}]});
  assert.match(html, /id="portals"/);
  assert.match(html, /Crossover/);
  assert.match(html, /Borderly/);
  assert.doesNotMatch(html, /OpenToMe returned no jobs/);
});

test('a missing board can migrate providers outside India without admitting unrelated companies', () => {
  const missing = [{ats:'greenhouse',token:'example',label:'Example'}];
  const result = discoverOpenToMeBoards({jobs:[row('ordinary'),row('example','United States')]},new Set(['greenhouse:example']),1,missing);
  assert.equal(result[0].token,'example');
  assert.equal(result[0].replaces,'greenhouse:example');
  assert.deepEqual(discoverOpenToMeBoards({jobs:[{...row('example','United States'),company:'Unrelated'}]},new Set(),5,missing),[]);
});

test('provider recovery requires matching company name, official domain and board slug', () => {
  const board={ats:'greenhouse',token:'example',label:'Example'};
  const html='"organization":{"organizationId":"id","name":"Example","publicWebsite":"https://example.com/","customJobsPageUrl":null,"hostedJobsPageSlug":"example","isDemoOrg":false,"theme":{}}';
  assert.equal(ashbyReplacement(board,html)?.replaces,'greenhouse:example');
  assert.equal(ashbyReplacement(board,html.replace('https://example.com/','https://unrelated.com/')),null);
  assert.equal(ashbyReplacement(board,html.replace('"name":"Example"','"name":"Other"')),null);
  assert.equal(ashbyReplacement(board,html.replace('"isDemoOrg":false','"isDemoOrg":true')),null);
});

test('migration capacity does not increase the allowance for ordinary boards', () => {
  const missing = [{ats:'greenhouse',token:'example',label:'Example'}];
  const result = discoverOpenToMeBoards({jobs:[row('one'),row('two'),row('three'),row('example','United States')]},new Set(),5,missing,false,1);
  assert.deepEqual(result.map(w => w.token),['example','one']);
});
