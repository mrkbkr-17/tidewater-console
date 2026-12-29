#!/usr/bin/env node
// The fresh-install browser check. Signs in to a console, runs every scenario of every plug-in asked for, and
// writes report.json, report.md and numbered screenshots into the output folder. Exit 0 = every scenario passed,
// 1 = at least one failed, 2 = the check itself could not start (console not answering, sign-in failed).
//
//   node check.mjs --base http://127.0.0.1:21090 --plugin s3 --mode live --out /tmp/fi-report
//
// Settings (flags, else the environment variable in brackets):
//   --base     the console's address                                   [TW_CHECK_BASE] default http://127.0.0.1:21090
//   --plugin   the S3 plug-in's id in the console                      [TW_CHECK_PLUGIN] default s3-sample (live: s3)
//   --mode     sample (made-up data, no sign-in page) or live          [TW_CHECK_MODE] default sample
//   --out      where the report and screenshots go                     [TW_CHECK_OUT] default ./report
//   --only     comma-separated scenario ids                            [TW_CHECK_ONLY]
//   --account  the tool's AWS account (12 digits)                      [TW_CHECK_ACCOUNT] sample: AWS's example
//   --other-account  some other account, for the refusal check         [TW_CHECK_OTHER_ACCOUNT] sample: AWS's example
//   --queue-arn      an SQS queue the bucket may notify                [TW_CHECK_QUEUE_ARN] default: tw-check-events in --account
//   --group    an Identity Center group in the owner list              [TW_CHECK_GROUP] sample: Data engineers
//   --short-name     the project short name every bucket starts with   [TW_CHECK_SHORT_NAME] default twcheck
// Live sign-in (Identity Center through the console's SAML sign-in): TW_CHECK_USER, TW_CHECK_PASSWORD_FILE and
// TW_CHECK_TOTP_FILE (owner-only files; the values are never printed or written to the report).

import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Run, StepFailed } from './lib.mjs';
import { signIn } from './signin.mjs';
import { scenarios as s3 } from './scenarios/s3.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'yes']);
  return acc;
}, []));
const opt = (flag, env, dflt) => args[flag] ?? process.env[env] ?? dflt;

const mode = opt('mode', 'TW_CHECK_MODE', 'sample');
const account = opt('account', 'TW_CHECK_ACCOUNT', mode === 'sample' ? '111122223333' : '');
const s = {
  mode,
  base: opt('base', 'TW_CHECK_BASE', 'http://127.0.0.1:21090').replace(/\/$/, ''),
  plugin: opt('plugin', 'TW_CHECK_PLUGIN', mode === 'sample' ? 's3-sample' : 's3'),
  out: opt('out', 'TW_CHECK_OUT', './report'),
  only: (opt('only', 'TW_CHECK_ONLY', '') || '').split(',').filter(Boolean),
  account,
  group: opt('group', 'TW_CHECK_GROUP', 'Data engineers'),
  shortName: opt('short-name', 'TW_CHECK_SHORT_NAME', 'twcheck'),
  otherAccountRoleArn: `arn:aws:iam::${opt('other-account', 'TW_CHECK_OTHER_ACCOUNT', '444455556666')}:role/tw-check-partner`,
  queueArn: opt('queue-arn', 'TW_CHECK_QUEUE_ARN', `arn:aws:sqs:us-east-1:${account}:tw-check-events`),
  roleArn: (name) => `arn:aws:iam::${account}:role/${name}`,
  applyTimeoutMs: Number(opt('apply-timeout', 'TW_CHECK_APPLY_TIMEOUT', mode === 'sample' ? '15000' : '120000')),
  runId: new Date().toISOString().slice(0, 16).replace(/[-:T]/g, ''),
};
if (!/^\d{12}$/.test(s.account)) {
  console.error('Set --account (the tool\'s AWS account, 12 digits) for a live run.');
  process.exit(2);
}

const report = { started: new Date().toISOString(), mode: s.mode, base: s.base, plugin: s.plugin, scenarios: [], left_behind: [] };
const out = { dir: s.out, shots: [], made: new Set() };
mkdirSync(s.out, { recursive: true });

// A browser that cannot start (not downloaded, or missing system libraries) is the check not starting: exit 2.
const browser = await chromium.launch().catch((e) => {
  console.error(`could not start the browser (npx playwright install chromium, or run in the Playwright image; freshinstall/README.md): ${String(e.message || e).split('\n')[0]}`);
  process.exit(2);
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const console_errors = [];
page.on('pageerror', (e) => console_errors.push(String(e).slice(0, 300)));

let code = 0;
try {
  const r0 = new Run(page, out, s);
  try {
    await signIn(page, s);
    await r0.shot('signed-in');
    // The plug-in must be listed and answering; if the console refused it, say why in its own words.
    const listed = await page.evaluate(async () => (await fetch('/api/v1/plugins')).json());
    const mine = (listed.registered || []).find((x) => x.id === s.plugin);
    const others = (listed.registered || []).filter((x) => x.id !== s.plugin && x.state !== 'ok');
    if (!mine) {
      const why = others.map((x) => `${x.id}: ${x.state} (${(x.reasons || []).join('; ')})`).join(', ');
      throw new Error(`the console does not list the plug-in ${s.plugin}${why ? `; it lists ${why}` : ''}`);
    }
    if (mine.state !== 'ok') throw new Error(`the console ${mine.state} the plug-in: ${(mine.reasons || []).join('; ')}`);
  } catch (e) {
    report.start_failed = e.message.split('\n')[0].slice(0, 400);
    code = 2;
  }
  if (!code) {
    const picked = s3.filter((x) => (!s.only.length || s.only.includes(x.id)));
    for (const sc of picked) {
      const entry = { id: sc.id, title: sc.title, result: 'pass', shots: [] };
      const before = out.shots.length;
      const t0 = Date.now();
      try {
        await sc.run(new Run(page, out, s), s);
      } catch (e) {
        entry.result = 'fail';
        entry.why = (e instanceof StepFailed ? e.message : `${e.name}: ${e.message.split('\n')[0]} ${(e.message.match(/waiting for (.*)/) || ['', ''])[1]}`).slice(0, 400);
        try { await new Run(page, out, s).shot(`${sc.id}-failed`); } catch { /* the page is gone */ }
        code = 1;
      }
      // Whatever a scenario made and did not delete (it failed half-way) is removed here, the way a person
      // would: grants first, then the bucket. The sandbox cleanup script is the backstop for anything left.
      for (const name of [...out.made]) {
        const r = new Run(page, out, s);
        try { await r.revokeAll(name); await r.deleteBucket(name); r.gone(name); } catch { /* left for the cleanup script */ }
      }
      entry.seconds = Math.round((Date.now() - t0) / 1000);
      entry.shots = out.shots.slice(before);
      report.scenarios.push(entry);
      console.log(`${entry.result.toUpperCase()}  ${sc.id}${entry.why ? `: ${entry.why}` : ''}`);
    }
  }
} finally {
  await browser.close();
}

report.finished = new Date().toISOString();
report.left_behind = [...out.made];
report.page_errors = console_errors;
report.passed = report.scenarios.filter((x) => x.result === 'pass').length;
report.failed = report.scenarios.filter((x) => x.result === 'fail').length;
writeFileSync(`${s.out}/report.json`, JSON.stringify(report, null, 2));
writeFileSync(`${s.out}/report.md`, markdown(report));
console.log(`${report.passed} passed, ${report.failed} failed${report.start_failed ? `; could not start: ${report.start_failed}` : ''}`);
process.exit(code);

// report.md, for people.
function markdown(r) {
  const lines = [`# Fresh-install check: ${r.failed || r.start_failed ? 'FAILED' : 'passed'}`, '',
    `Mode ${r.mode}, console ${r.base}, plug-in ${r.plugin}. ${r.started} to ${r.finished}.`, ''];
  if (r.start_failed) lines.push(`**Could not start:** ${r.start_failed}`, '');
  lines.push('| Scenario | Result | Seconds | Why |', '|---|---|---|---|');
  for (const x of r.scenarios) lines.push(`| ${x.title} | ${x.result} | ${x.seconds} | ${x.why ?? ''} |`);
  if (r.left_behind.length) lines.push('', `Left behind for the cleanup script: ${r.left_behind.join(', ')}`);
  if (r.page_errors.length) lines.push('', 'Page errors:', ...r.page_errors.map((e) => `- ${e}`));
  return `${lines.join('\n')}\n`;
}
