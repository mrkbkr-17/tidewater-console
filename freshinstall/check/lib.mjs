// Small helpers that drive the console the way a person does: menus, pop-up cards, plan, confirm, apply.
// Everything is found by what a person reads on the screen (labels, button words), never by internal ids,
// so a check fails when the page stops making sense to a person, not when the code is tidied.

// A step that did not go as a person would expect, in words for the report.
export class StepFailed extends Error {}

// The confirm button's words: the plan answer's own (contract: confirm_label, such as "Create bucket" or "Delete
// bucket"), else the console's own words for a tool that names nothing. The console draws the same.
export const FALLBACK_CONFIRM = 'Make these changes';
// The words on the confirm button for this plan answer.
export function confirmLabel(answer) {
  const label = answer && typeof answer.confirm_label === 'string' ? answer.confirm_label.trim() : '';
  return label || FALLBACK_CONFIRM;
}
const PLAN_PATH = /^\/api\/v1\/plugins\/[^/]+\/plan$/;

// One scenario's way through the console, with its screenshots.
export class Run {
  constructor(page, out, settings) {
    this.page = page;
    this.out = out;          // { dir, shots: [] }
    this.s = settings;       // from check.mjs: base, plugin, mode, ...
    this.plans = 0;          // plan answers seen, and the last one: its button's words are pressed
    this.lastPlan = null;
    page.on('response', async (r) => {
      if (r.request().method() !== 'POST' || !PLAN_PATH.test(new URL(r.url()).pathname)) return;
      try { this.lastPlan = await r.json(); } catch { this.lastPlan = null; }
      this.plans += 1;
    });
  }

  // The confirm button of the plan on the card, found by the words the plan answer gave it.
  async confirmButton(after = 0) {
    for (let i = 0; i < 100 && this.plans <= after; i++) await this.settle(200);
    return this.dialog().getByRole('button', { name: confirmLabel(this.lastPlan), exact: true });
  }

  // A numbered screenshot in the report folder; the number keeps their order.
  async shot(label) {
    this.out.n = (this.out.n || 0) + 1;
    const file = `${String(this.out.n).padStart(3, '0')}-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;
    await this.page.screenshot({ path: `${this.out.dir}/${file}` });
    this.out.shots.push(file);
    return file;
  }

  // The pop-up card on top.
  dialog() { return this.page.getByRole('dialog').last(); }

  async dialogText() {
    const d = this.page.getByRole('dialog');
    return (await d.count()) ? await d.last().innerText() : '';
  }

  // Give the page a moment to draw.
  async settle(ms = 600) { await this.page.waitForTimeout(ms); }

  // The S3 section's Buckets tab, with the search box filled in.
  async buckets(query = '') {
    const url = `${this.s.base}/app/p/${this.s.plugin}/${this.s.plugin}${query ? `?q=${encodeURIComponent(query)}` : ''}`;
    await this.page.goto(url);
    await this.page.getByLabel('Search buckets').waitFor({ timeout: 20000 });
    await this.settle(800);
  }

  // Whether searching for query lists the bucket.
  async searchFinds(query, name) {
    await this.buckets();
    await this.page.getByLabel('Search buckets').fill(query);
    await this.settle(800);
    const rows = await this.page.getByRole('button', { name: new RegExp(`^${esc(name)}`) }).count();
    return rows > 0;
  }

  // The bucket's own card, opened from the list.
  async openBucket(name) {
    await this.buckets(name);
    await this.page.getByRole('button', { name: new RegExp(`^${esc(name)}`) }).first().click();
    await this.dialog().getByText(name).first().waitFor({ timeout: 15000 });
    await this.settle();
  }

  // A button inside the open pop-up card.
  async press(name) {
    await this.dialog().getByRole('button', { name, exact: true }).click();
    await this.settle(900);
  }

  // A pop-up form folds what needs nothing from the person under "More options" (contract section 4, "Form
  // layout"), or in a calmer form's row of that name or "Advanced settings", behind its Change: an optional empty field such as New bucket's Description is not drawn until it is opened. A person
  // opens it to reach such a field, so the check does the same; a field missing even then still fails the step.
  async reveal(target) {
    if (await target.count()) return target;
    const more = this.dialog().getByRole('button', { name: /^(Change )?(More options|Advanced settings)\b/i });
    if (await more.count() && (await more.first().getAttribute('aria-expanded')) !== 'true') {
      await more.first().click();
      await this.settle(300);
    }
    return target;
  }

  // Pick one of a form field's choices.
  async choose(field, value) {
    const target = this.dialog().locator(`label:has(input[name="pf-${field}"][value="${value}"])`);
    await (await this.reveal(target)).click();
  }

  // Type into a form field.
  async fill(field, value) {
    await (await this.reveal(this.dialog().locator(`#pf-${field}`))).fill(value);
  }

  // Pick from a form field's list, by the words shown.
  async select(field, label) {
    await (await this.reveal(this.dialog().locator(`#pf-${field}`))).selectOption({ label });
  }

  // Show the plan, check it names what we expect, confirm (typing the bucket name back when asked),
  // apply, and read the result. Returns { plan, result }.
  async planAndApply({ expectInPlan = [], typeBack = '' } = {}) {
    const show = this.dialog().getByRole('button', { name: 'Show the plan' });
    const seen = this.plans;
    const clicked = (await show.count()) > 0;
    if (clicked) await show.click();   // some actions (Delete) open straight on their plan
    const make = await this.confirmButton(clicked ? seen : 0);
    try {
      await make.waitFor({ timeout: 20000 });
    } catch {
      throw new StepFailed(`no plan was shown: ${firstLines(await this.dialogText())}`);
    }
    const plan = await this.dialogText();
    for (const words of expectInPlan) {
      if (!plan.includes(words)) throw new StepFailed(`the plan does not mention "${words}"`);
    }
    await this.shot('plan');
    const asked = plan.match(/Type (\S+) to confirm/);
    if (asked || typeBack) {
      if (typeBack && asked && asked[1] !== typeBack) throw new StepFailed(`asked to type ${asked[1]}, expected ${typeBack}`);
      await this.dialog().getByRole('textbox').last().fill(typeBack || asked[1]);
    }
    await make.click();
    await this.dialog().getByText(/^Done\b|could not|refused|failed|differs/i).first()
      .waitFor({ timeout: this.s.applyTimeoutMs });
    const result = await this.dialogText();
    await this.shot('applied');
    if (!/Read back after the change: as planned/.test(result)) {
      throw new StepFailed(`the change did not read back as planned: ${firstLines(result)}`);
    }
    const close = this.dialog().getByRole('button', { name: /^(Close|Done)$/ });
    if (await close.count()) await close.first().click();
    await this.settle();
    return { plan, result };
  }

  // Show the plan and expect the tool to refuse, in plain words, before anything is planned.
  async expectRefused(pattern) {
    await this.dialog().getByRole('button', { name: 'Show the plan' }).click();
    await this.settle(1500);
    const text = await this.dialogText();
    const planned = await this.dialog().getByLabel('The plan', { exact: true }).count();
    await this.shot('refused');
    if (planned) throw new StepFailed('the tool made a plan for something it must refuse');
    if (!pattern.test(text)) throw new StepFailed(`no refusal in plain words: ${firstLines(text)}`);
    return text;
  }

  // The New bucket form. Returns the bucket name the form suggested.
  async newBucket({ scope, shortName, environment = 'dev', region, description, sensitivity = 'internal',
                    retention, lock, lockDays }) {
    await this.buckets();
    await this.page.getByRole('button', { name: 'New bucket' }).click();
    await this.dialog().getByText('BUCKET NAME', { exact: false }).first().waitFor({ timeout: 15000 });
    await this.choose('scope', scope);
    if (shortName) await this.fill('project', shortName);
    await this.choose('environment', environment);
    if (region) await this.choose('region', region);
    if (description) await this.fill('description', description);
    await this.choose('sensitivity', sensitivity);
    if (retention) await this.select('retention', retention);
    if (lock) await this.choose('object_lock', lock);
    if (lockDays) await this.fill('lock_days', String(lockDays));
    await this.settle(500);
    const name = await this.suggestedName();
    await this.shot('new-bucket-form');
    return name;
  }

  // The bucket name the New bucket form shows.
  async suggestedName() {
    const text = await this.dialogText();
    const m = text.match(/BUCKET NAME\s*(?:\n\s*Edit)?\s*\n\s*([a-z0-9][a-z0-9.-]{2,62})\s*\n/i);
    if (!m) throw new StepFailed('the New bucket form shows no bucket name');
    return m[1];
  }

  // The value under a label on the open card; null when it is not there.
  async detailField(label) {
    const text = await this.dialogText();
    const m = text.match(new RegExp(`\\n${esc(label)}\\n([^\\n]+)`));
    return m ? m[1].trim() : null;
  }

  // Who gets access: a name from the owner list (people and groups), or Other… with a user name or role ARN.
  async pickWho({ who, other }) {
    if (other) {
      await this.dialog().locator('#pf-who').selectOption({ label: 'Other…' });
      await this.dialog().getByLabel('Who: your own value').fill(other);
    } else {
      await this.dialog().locator('#pf-who').selectOption({ label: who });
    }
  }

  // Add access on a bucket's Access card, then check the card lists it.
  async grant(name, { who, other, level, folder, expect }) {
    await this.openBucket(name);
    await this.press('Access');
    await this.press('Add access');
    await this.pickWho({ who, other });
    await this.choose('level', level);
    if (folder) await this.fill('folder', folder);
    await this.planAndApply();
    await this.openBucket(name);
    await this.press('Access');
    if (!(await this.dialogText()).includes(expect)) throw new StepFailed(`the Access card does not list ${expect}`);
    await this.shot(`access-${level}`);
  }

  // Which buckets exist now, so check.mjs can remove what a failed scenario left.
  made(name) { this.out.made.add(name); }
  gone(name) { this.out.made.delete(name); }

  // Remove every grant the Access card lists (each through its own plan and confirm).
  async revokeAll(name) {
    for (let i = 0; i < 20; i += 1) {
      await this.openBucket(name);
      await this.press('Access');
      const remove = this.dialog().getByRole('button', { name: /^Remove / });
      if (!(await remove.count())) return;
      await remove.first().click();
      await this.settle(900);
      await this.planAndApply();
    }
    throw new StepFailed('grants keep coming back after Remove');
  }

  // Delete an empty bucket from its page (typed confirmation). A tool that refuses must say why on the screen:
  // a Delete button that does nothing is a failure, even when the refusal itself is right. With expectRefusal,
  // a refusal shown in the card is the outcome wanted: it is photographed, the card closed, and its words
  // returned as { refused }; without it, any refusal fails the step.
  async deleteBucket(name, { expectRefusal = false } = {}) {
    await this.openBucket(name);
    const refusals = [];
    const listen = async (res) => {
      if (res.request().method() === 'POST' && res.status() >= 400) {
        try { refusals.push((await res.json()).error || ''); } catch { refusals.push(String(res.status())); }
      }
    };
    this.page.on('response', listen);
    try {
      await this.press('Delete (empty buckets only)');
      await this.settle(800);
    } finally {
      this.page.off('response', listen);
    }
    const shown = await this.dialogText();
    if (refusals.length && !shown.includes(refusals[0].split(': ').pop())) {
      await this.shot('delete-silent');
      throw new StepFailed(`Delete did nothing on the screen; the tool said: ${refusals[0]}`);
    }
    if (refusals.length) {
      await this.shot('delete-refused');
      if (/Working out the exact changes/.test(shown)) throw new StepFailed('the refused card still says "Working out the exact changes"');
      if (!expectRefusal) throw new StepFailed(`Delete was refused: ${refusals[0]}`);
      const close = this.dialog().getByRole('button', { name: 'Close', exact: true });
      if (await close.count()) await close.last().click();
      await this.settle();
      return { refused: refusals[0], shown };
    }
    await this.planAndApply({ typeBack: name });
    return {};
  }
}

// Text as a regular expression that finds just that text.
export function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// The start of a card's text on one line, for a reason in the report.
export function firstLines(text, n = 4) {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, n).join(' / ').slice(0, 300);
}
