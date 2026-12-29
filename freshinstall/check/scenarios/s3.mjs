// The S3 scenarios: the common ways teams use buckets, each driven through the console like a
// person would, each ending with its bucket deleted again. The sandbox cleanup script removes anything a failed
// run leaves behind.
//
// Settings come from check.mjs (`s`): s.shortName (the project short name every bucket starts with), s.group
// (an Identity Center group in the owner list), s.roleArn(name) (a role in the tool's own account),
// s.otherAccountRoleArn (a role in some other account), s.queueArn (an SQS queue for event notifications).

import { StepFailed } from '../lib.mjs';

// A description that names the run, so what is left behind can be told apart.
const tag = (s, words) => `${words} - fresh-install check ${s.runId}`;

// In the order they run. run(r, s): r is the Run (lib.mjs), s the settings; it throws when a step fails.
export const scenarios = [
  {
    id: 'workspace',
    title: 'Personal workspace: make it, find it with search, versioning on, delete it when empty',
    async run(r, s) {
      const name = await r.newBucket({ scope: 'personal', description: tag(s, 'scratch space') });
      await r.planAndApply({ expectInPlan: ['CreateBucket', 'Switch versioning on', 'Block all public access'] });
      r.made(name);
      if (!(await r.searchFinds(name.split('-').slice(0, 2).join('-'), name))) {
        throw new StepFailed('search by the start of the name does not find the new bucket');
      }
      if (!(await r.searchFinds('scratch space', name))) throw new StepFailed('search by description does not find it');
      await r.openBucket(name);
      if ((await r.detailField('Versioning')) !== 'on') throw new StepFailed('versioning is not on');
      await r.shot('workspace-detail');
      await r.deleteBucket(name);
      r.gone(name);
      if (await r.searchFinds(name, name)) throw new StepFailed('the deleted bucket is still listed');
    },
  },
  {
    id: 'data-lake',
    title: 'Data lake landing zone: project bucket, a group gets Read+write, a reader role gets Read, Intelligent-Tiering archive tiers on',
    async run(r, s) {
      const name = await r.newBucket({ scope: 'project', shortName: s.shortName, description: tag(s, 'landing zone') });
      await r.planAndApply({ expectInPlan: ['CreateBucket'] });
      r.made(name);
      await r.grant(name, { who: `Group: ${s.group}`, level: 'read-write', expect: s.group });
      await r.grant(name, { other: s.roleArn('tw-check-reader'), level: 'read', folder: 'curated/', expect: 'tw-check-reader' });
      await r.openBucket(name);
      await r.press('Set archive tiers');
      await r.choose('choice', 'on');
      await r.planAndApply();
      await r.openBucket(name);
      if (!/^on/.test((await r.detailField('Archive tiers')) || '')) throw new StepFailed('archive tiers are not on');
      await r.shot('data-lake-detail');
      await r.revokeAll(name);
      await r.deleteBucket(name);
      r.gone(name);
    },
  },
  {
    id: 'backups',
    title: 'Backups and archives: object lock in governance mode, archive after 90 days, long keeping',
    async run(r, s) {
      const name = await r.newBucket({ scope: 'project', shortName: s.shortName, description: tag(s, 'database dumps'),
                                       retention: 'standard (365 days)', lock: 'governance', lockDays: 30 });
      await r.planAndApply({ expectInPlan: ['CreateBucket', 'Switch versioning on'] });
      r.made(name);
      await r.openBucket(name);
      await r.press('Change settings');
      await r.fill('transitions', 'GLACIER:90');
      await r.planAndApply();
      await r.openBucket(name);
      if (!/governance/i.test((await r.detailField('Object lock')) || '')) throw new StepFailed('object lock is not in governance mode');
      // tidewater-s3 0.6 shows moves as "Storage class" ("Glacier Flexible after 90 days"); older ones as "Transitions".
      const moves = (await r.detailField('Storage class')) || (await r.detailField('Transitions')) || '';
      if (!/90/.test(moves)) throw new StepFailed('the 90-day transition is not shown');
      await r.shot('backups-detail');
      await r.deleteBucket(name);
      r.gone(name);
    },
  },
  {
    id: 'app-files',
    title: 'Application file storage: an app role gets Read+write, new files send an event, public access stays blocked',
    async run(r, s) {
      const name = await r.newBucket({ scope: 'project', shortName: s.shortName, description: tag(s, 'app uploads') });
      await r.planAndApply();
      r.made(name);
      await r.grant(name, { other: s.roleArn('tw-check-app'), level: 'read-write', expect: 'tw-check-app' });
      await r.openBucket(name);
      await r.press('Set event notifications');
      await r.choose('event', 'created');
      await r.fill('target', s.queueArn);
      await r.planAndApply();
      await r.openBucket(name);
      await r.press('Access');
      if (!(await r.dialogText()).includes('Public access blocked')) throw new StepFailed('public access is not shown as blocked');
      await r.shot('app-files-detail');
      await r.revokeAll(name);
      await r.deleteBucket(name);
      r.gone(name);
    },
  },
  {
    id: 'logs',
    title: 'Log storage: only a service role may write, files expire after 30 days',
    async run(r, s) {
      const name = await r.newBucket({ scope: 'project', shortName: s.shortName, description: tag(s, 'service logs'),
                                       retention: 'short (30 days)' });
      await r.planAndApply({ expectInPlan: ['expire after 30 days'] });
      r.made(name);
      await r.grant(name, { other: s.roleArn('tw-check-log-writer'), level: 'read-write', expect: 'tw-check-log-writer' });
      await r.openBucket(name);
      if (!/30 days/.test((await r.detailField('Objects kept')) || '')) throw new StepFailed('objects are not kept for 30 days');
      await r.shot('logs-detail');
      await r.revokeAll(name);
      await r.deleteBucket(name);
      r.gone(name);
    },
  },
  {
    id: 'compliance',
    title: 'Compliance hold: compliance mode warns it cannot be undone and asks for the name typed back',
    sandboxOnly: true,
    async run(r, s) {
      const name = await r.newBucket({ scope: 'project', shortName: s.shortName, description: tag(s, 'legal hold'),
                                       lock: 'compliance', lockDays: 1 });
      const text = await r.dialogText();
      if (!/not even the root user/i.test(text)) throw new StepFailed('compliance mode shows no strong warning');
      await r.planAndApply({ typeBack: name });
      r.made(name);
      await r.openBucket(name);
      if (!/compliance/i.test((await r.detailField('Object lock')) || '')) throw new StepFailed('object lock is not in compliance mode');
      await r.shot('compliance-detail');
      // No object was ever written, so the empty bucket can still be deleted.
      await r.deleteBucket(name);
      r.gone(name);
    },
  },
  {
    id: 'delete-says-why',
    title: 'Deleting a bucket that still has grants is refused, and the page says why',
    async run(r, s) {
      const name = await r.newBucket({ scope: 'project', shortName: s.shortName, description: tag(s, 'delete with grants') });
      await r.planAndApply();
      r.made(name);
      await r.grant(name, { other: s.roleArn('tw-check-reader'), level: 'read', expect: 'tw-check-reader' });
      const first = await r.deleteBucket(name, { expectRefusal: true });   // fails when the refusal is not shown
      if (!first.refused) { r.gone(name); throw new StepFailed('a bucket with grants was deleted'); }
      if (!/grant|access/i.test(first.shown)) throw new StepFailed(`the refusal does not say why: ${first.refused}`);
      // With the grants removed, the same Delete goes through.
      await r.revokeAll(name);
      await r.deleteBucket(name);
      r.gone(name);
    },
  },
  {
    id: 'other-account-refused',
    title: 'Sharing with another account is refused in the free tool',
    async run(r, s) {
      const name = await r.newBucket({ scope: 'project', shortName: s.shortName, description: tag(s, 'partner share') });
      await r.planAndApply();
      r.made(name);
      await r.openBucket(name);
      await r.press('Access');
      await r.press('Add access');
      await r.pickWho({ other: s.otherAccountRoleArn });
      await r.choose('level', 'read');
      await r.expectRefused(/this account|another account|other account|not allowed|refuse/i);
      await r.deleteBucket(name);
      r.gone(name);
    },
  },
];
