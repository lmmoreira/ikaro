'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { NOTHING_TO_TEST, mainHealth } = require('./main-health.cjs');

const job = (name, conclusion = 'success') => ({ name, conclusion });
const GREEN = [job('Detect changes'), job('App tests / E2E'), job('App tests / Test Verdict')];
const detected = (conclusion) => ({
  ...job('Detect changes'),
  steps: [{ name: NOTHING_TO_TEST, conclusion }],
});
const NOTHING = [detected('success'), job('App tests', 'skipped')];

// Newest first, as the API answers. Each run is `{ jobs, status?, conclusion? }`.
function fakeApi(runs, { perPage = 100, jobsPerPage = 100 } = {}) {
  return (endpoint) => {
    const url = new URL(endpoint, 'https://api.test/');
    const page = Number(url.searchParams.get('page'));
    const slice = (items, size) => items.slice((page - 1) * size, page * size);
    const id = /runs\/(\d+)\/jobs$/.exec(url.pathname)?.[1];
    if (id === undefined) {
      const all = runs.map((run, index) => ({
        id: index,
        status: run.status ?? 'completed',
        conclusion: run.conclusion ?? 'success',
        html_url: `run-${index}`,
      }));
      return { workflow_runs: slice(all, perPage) };
    }
    const { jobs } = runs[Number(id)];
    return { total_count: jobs.length, jobs: slice(jobs, jobsPerPage) };
  };
}

const health = (runs, options) => mainHealth(fakeApi(runs, options)).health;

test('the newest run that tested something decides', () => {
  assert.equal(health([{ jobs: GREEN }]), 'green');
  for (const conclusion of ['failure', 'cancelled', 'timed_out']) {
    const jobs = [job('Detect changes'), job('App tests / E2E', conclusion)];
    assert.equal(health([{ jobs, conclusion }, { jobs: GREEN }]), 'red', conclusion);
  }
});

test('a newer run with nothing to test does not hide a red one', () => {
  const red = { jobs: [job('Detect changes'), job('App tests / E2E', 'failure')] };
  assert.equal(health([{ jobs: NOTHING }, red]), 'red');
  assert.equal(health([{ jobs: NOTHING }, { jobs: GREEN }]), 'green');
});

test('a run still testing is pending', () => {
  const running = [job('Detect changes'), job('App tests / E2E', null)];
  assert.equal(health([{ jobs: running, status: 'in_progress', conclusion: null }]), 'pending');
  assert.equal(health([{ jobs: [], status: 'queued', conclusion: null }]), 'pending');
});

test('a failed or cancelled detect, or a cancelled run, is red', () => {
  const failed = [job('Detect changes', 'failure'), job('App tests', 'skipped')];
  assert.equal(health([{ jobs: failed, conclusion: 'failure' }]), 'red');
  assert.equal(health([{ jobs: NOTHING, conclusion: 'cancelled' }]), 'red');
  assert.equal(health([{ jobs: [], conclusion: 'cancelled' }]), 'red');
});

test('incomplete job data is unknown', () => {
  for (const jobs of [
    [],
    [job('Detect changes')],
    [job('Detect changes', null)],
    [job('Detect changes'), job('App tests / E2E')],
    [job('Detect changes'), job('App tests / Test Verdict', null)],
  ]) {
    assert.equal(health([{ jobs }]), 'unknown', JSON.stringify(jobs));
  }
});

test('runs and jobs are read across every page', () => {
  const runs = [{ jobs: NOTHING }, { jobs: NOTHING }, { jobs: GREEN }];
  assert.equal(health(runs, { perPage: 1, jobsPerPage: 1 }), 'green');
});

test('no deciding run, an API error and an unreadable reply are unknown', () => {
  assert.equal(health([{ jobs: NOTHING }]), 'unknown');
  assert.equal(
    mainHealth(() => {
      throw new Error('HTTP 502');
    }).health,
    'unknown',
  );
  assert.equal(mainHealth(() => ({})).health, 'unknown');
});

test('a skipped test job without a confirmed detect answer is unknown, not passed over', () => {
  for (const detect of [job('Detect changes'), detected('skipped')]) {
    const jobs = [detect, job('App tests', 'skipped')];
    assert.equal(health([{ jobs }, { jobs: GREEN }]), 'unknown');
  }
});

test('deploy-staging.yml has the step that confirms there is nothing to test', () => {
  const workflow = fs.readFileSync(
    path.join(__dirname, '../.github/workflows/deploy-staging.yml'),
    'utf8',
  );
  assert.ok(
    workflow.includes(
      `- name: ${NOTHING_TO_TEST}\n        if: steps.paths.outputs.test == 'false'`,
    ),
  );
});
