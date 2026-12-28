import { expect, type Page } from '@playwright/test';
import { test } from './support/mockTest';
import { healthy, openDayEditor, setup } from './support/familyHarness';

const member = { user_id: 'family-member-2', role: 'member', status: 'active', name: 'Member Two',
  sex: 'FEMALE', age: 30, height_cm: 165, weight_kg: 65, activity: 1.375, goal: 'MAINTAIN' };

async function savedSelection(page: Page) {
  return page.evaluate(() => {
    const key = Object.keys(sessionStorage).find(key => key.startsWith('fitfocus.family-planning.draft.v1:'));
    const value = key && JSON.parse(sessionStorage.getItem(key) ?? 'null');
    const breakfast = value?.drafts.selections.find((item: { slot: string }) => item.slot === 'breakfast');
    return { explicit: value?.selectionDraft, includesMember: Boolean(breakfast?.participantShares['family-member-2']) };
  });
}

test('a pending guarded draft never acknowledges a selection before keeping it locally', async ({ page }) => {
  const { counts, errors } = await setup(page, 'normal', { familyMembers: [member] });
  await openDayEditor(page);
  const memberChoice = page.getByRole('group', { name: 'Завтрак', exact: true }).getByRole('checkbox', { name: 'Member Two', exact: true });
  await expect(memberChoice).toBeChecked();
  const prior = { explicit: false, includesMember: true };
  await expect.poll(() => savedSelection(page)).toEqual(prior);

  // A real readwrite transaction temporarily queues the auth-fence read, but never writes.
  await page.evaluate(() => new Promise<void>((ready, reject) => {
    const open = indexedDB.open('fitfocus-user-state-v1');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('outbox_meta', 'readwrite');
      const store = tx.objectStore('outbox_meta');
      let held = true;
      const release = () => { held = false; };
      const deadline = performance.now() + 12_000;
      addEventListener('release-draft-test-fence', release, { once: true });
      tx.oncomplete = () => { removeEventListener('release-draft-test-fence', release); db.close(); };
      const pump = () => { store.get('auth-fence').onsuccess = () => {
        if (held && performance.now() < deadline) pump();
      }; };
      pump();
      ready();
    };
  }));
  try {
    await memberChoice.click();
    await expect(page.locator('.fp-draft-note')).toHaveText('Сохраняем выбор участников…');
    await expect(memberChoice).toBeChecked();
    await expect(memberChoice).toBeDisabled();
    expect(await savedSelection(page)).toEqual(prior);
  } finally {
    await page.evaluate(() => { dispatchEvent(new Event('release-draft-test-fence')); });
  }

  await expect(memberChoice).not.toBeChecked();
  const stored = { explicit: true, includesMember: false };
  expect(await savedSelection(page)).toEqual(stored);
  await page.reload();
  await openDayEditor(page);
  await expect(memberChoice).not.toBeChecked();
  expect(await savedSelection(page)).toEqual(stored);
  expect(counts.put).toBe(0);
  await healthy(page, errors);
});

test('an unavailable tab cache leaves the prior selection visible and allows retry', async ({ page }) => {
  const { counts, errors } = await setup(page, 'normal', { familyMembers: [member] });
  await openDayEditor(page);
  const memberChoice = page.getByRole('group', { name: 'Завтрак', exact: true }).getByRole('checkbox', { name: 'Member Two', exact: true });
  await expect(memberChoice).toBeChecked();
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage && key.startsWith('fitfocus.family-planning.draft.v1:') && JSON.parse(value).selectionDraft === true) {
        throw new DOMException('Synthetic full tab cache', 'QuotaExceededError');
      }
      return setItem.call(this, key, value);
    };
    addEventListener('release-draft-test-quota', () => { Storage.prototype.setItem = setItem; }, { once: true });
  });
  try {
    await memberChoice.click();
    await expect(page.locator('.fp-draft-note')).toHaveText('Выбор участников не изменён: не удалось сохранить черновик. Повторите.');
    await expect(memberChoice).toBeChecked();
  } finally {
    await page.evaluate(() => { dispatchEvent(new Event('release-draft-test-quota')); });
  }
  await memberChoice.click();
  await expect(memberChoice).not.toBeChecked();
  expect(await savedSelection(page)).toEqual({ explicit: true, includesMember: false });
  expect(counts.put).toBe(0);
  await healthy(page, errors);
});
