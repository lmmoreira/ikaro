'use strict';

// Is `main` green? A pull request runs only part of the tests (TD84-S4), so a change can pass it and
// fail on `main`. `/pr-land` runs this before the merge ask:
//
//   node scripts/main-health.cjs
//
// It walks the `deploy-staging.yml` runs of `main` from the newest. A run that had nothing to test is
// passed over; the first other run decides: green (its test jobs all passed), red (detect or a test
// failed or was cancelled) or pending. Anything it cannot read is unknown. Exit 0 only on green.

const { execFileSync } = require('node:child_process');

const RUNS = 'repos/{owner}/{repo}/actions/workflows/deploy-staging.yml/runs';
const JOBS = (id) => `repos/{owner}/{repo}/actions/runs/${id}/jobs`;
// The job names of deploy-staging.yml and app-tests.yml.
const DETECT = 'Detect changes';
const NOTHING_TO_TEST = 'Nothing to test';
const TESTS = 'App tests';
const VERDICT = 'App tests / Test Verdict';
const BROKEN = new Set(['failure', 'cancelled', 'timed_out', 'startup_failure']);
const PAGE = 100;

function ghApi(endpoint) {
  const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  return JSON.parse(
    execFileSync('gh', ['api', endpoint], { ...options, maxBuffer: 64 * 1024 * 1024 }),
  );
}

function jobsOf(api, id) {
  const jobs = [];
  for (let page = 1; ; page += 1) {
    const reply = api(`${JOBS(id)}?per_page=${PAGE}&page=${page}`);
    if (!Array.isArray(reply?.jobs) || !Number.isInteger(reply.total_count)) {
      throw new Error(`run ${id}: unreadable job list`);
    }
    jobs.push(...reply.jobs);
    if (jobs.length >= reply.total_count) return jobs;
    if (!reply.jobs.length) throw new Error(`run ${id}: incomplete job list`);
  }
}

/** `null` means the run had nothing to test and says nothing about `main`. */
function judgeRun(run, jobs) {
  const running = run.status !== 'completed';
  const missing = running ? 'pending' : 'unknown';
  const detect = jobs.find((job) => job.name === DETECT);
  if (!detect) return run.conclusion === 'cancelled' ? 'red' : missing;
  if (BROKEN.has(detect.conclusion)) return 'red';
  if (detect.conclusion !== 'success') return missing;

  const tests = jobs.filter((job) => job.name === TESTS || job.name.startsWith(`${TESTS} /`));
  if (tests.some((job) => BROKEN.has(job.conclusion))) return 'red';
  // A skipped test job alone proves nothing: a missing detect output skips it too.
  const nothingToTest = detect.steps?.some(
    (step) => step.name === NOTHING_TO_TEST && step.conclusion === 'success',
  );
  if (nothingToTest) return run.conclusion === 'cancelled' ? 'red' : null;
  const verdict = tests.find((job) => job.name === VERDICT);
  if (verdict?.conclusion === 'success' && tests.every((job) => job.conclusion === 'success')) {
    return 'green';
  }
  if (run.conclusion === 'cancelled') return 'red';
  return missing;
}

function mainHealth(api = ghApi) {
  try {
    for (let page = 1; ; page += 1) {
      const reply = api(`${RUNS}?branch=main&per_page=${PAGE}&page=${page}`);
      if (!Array.isArray(reply?.workflow_runs)) throw new Error('unreadable run list');
      if (!reply.workflow_runs.length) {
        return { health: 'unknown', reason: 'no run on main ran the tests' };
      }
      for (const run of reply.workflow_runs) {
        const health = judgeRun(run, jobsOf(api, run.id));
        if (health) return { health, reason: run.html_url };
      }
    }
  } catch (error) {
    return { health: 'unknown', reason: error.message };
  }
}

module.exports = { NOTHING_TO_TEST, judgeRun, mainHealth };

if (require.main === module) {
  const { health, reason } = mainHealth();
  console.log(`main is ${health}: ${reason}`);
  process.exitCode = health === 'green' ? 0 : 1;
}
