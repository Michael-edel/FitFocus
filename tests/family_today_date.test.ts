import { describe, expect, it } from 'vitest';
import { planningDay } from '../e2e/support/familyPlanningFixture';
import { todayPlanFromResponse } from '../features/familyPlanning/useFamilyPlanning';
import { localDateISO, emptyDrafts, readDraftCache } from '../features/familyPlanning/planningUiState';

const familyId = 'test-family', owner = 'test-owner';
const oldDate = '2026-12-17', newDate = '2026-12-18';
const snapshot = (date: string, recipeId: string) => ({
  familyId, weekStart: date, version: 1, menu: planningDay(owner, date, 1, [{
    slot: 'dinner', recipeId, participantShares: { [owner]: 1 },
  }]),
});

describe('Today is independent of the retained family editor', () => {
  it('takes the current local day after midnight without replacing the editor selection', () => {
    const before = localDateISO(new Date(2026, 11, 17, 23, 59));
    const after = localDateISO(new Date(2026, 11, 18, 0, 1));
    const drafts = readDraftCache(JSON.stringify({ version: 1, drafts: { ...emptyDrafts(before), manualName: 'Черновик' } }), emptyDrafts(after));
    expect(drafts.date).toBe(oldDate);
    expect(drafts.manualName).toBe('Черновик');
    const yesterday = snapshot(before, 'chicken-rice-v1');
    const today = snapshot(after, 'tofu-rice-v1');
    expect(() => todayPlanFromResponse({ snapshot: yesterday }, familyId, after)).toThrow();
    expect(todayPlanFromResponse({ snapshot: today }, familyId, after)?.planningV1.meals[0].recipeId).toBe('tofu-rice-v1');
  });

  it('does not substitute another family or day when no dinner is planned', () => {
    expect(todayPlanFromResponse({ snapshot: { familyId, weekStart: newDate, version: 0, menu: null } }, familyId, newDate)).toBeNull();
    expect(() => todayPlanFromResponse({ snapshot: snapshot(newDate, 'tofu-rice-v1') }, 'other-family', newDate)).toThrow();
    expect(() => todayPlanFromResponse({ snapshot: { ...snapshot(oldDate, 'chicken-rice-v1'), weekStart: newDate } }, familyId, newDate)).toThrow();
  });
});
