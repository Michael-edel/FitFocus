import React, { useEffect, useState } from 'react';
import type { FamilyRoster, PlannedFamilyMenu } from '../../domain/familyPlanning';
import { localDateISO, prettyQuantity } from './planningUiState';

type Props = {
  readToday: (date: string, signal: AbortSignal) => Promise<PlannedFamilyMenu | null>;
  editorDate: string;
  roster: FamilyRoster | null;
  onMenu: () => void;
  onShopping: () => void;
};
type Result = { date: string; revision: number; plan: PlannedFamilyMenu | null; error: boolean };

export function FamilyTodayCard({ readToday, editorDate, roster, onMenu, onShopping }: Props) {
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const date = localDateISO();
  useEffect(() => {
    let timeout = 0;
    const refreshToday = () => refresh(previous => previous + 1);
    const scheduleMidnight = () => {
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      timeout = window.setTimeout(() => { refreshToday(); scheduleMidnight(); }, Math.max(1, midnight.getTime() - Date.now()));
    };
    const resume = () => { if (!document.hidden) refreshToday(); };
    scheduleMidnight();
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, []);
  useEffect(() => {
    const request = new AbortController();
    void readToday(date, request.signal).then(
      plan => { if (!request.signal.aborted) setResult({ date, revision, plan, error: false }); },
      () => { if (!request.signal.aborted) setResult({ date, revision, plan: null, error: true }); },
    );
    return () => request.abort();
  }, [date, revision, readToday]);
  const current: Result | null = result?.date === date && result.revision === revision ? result : null;
  const dinner = current?.plan?.planningV1.meals.find(meal =>
    meal.slot === 'dinner' && Object.keys(meal.participantShares).length > 0);
  const recipe = current?.plan?.planningV1.recipes.find(item => item.recipeId === dinner?.recipeId);
  const stale = !!current?.plan && !!roster && current.plan.planningV1.rosterVersion !== roster.rosterVersion;
  return <section className="fp-card" aria-label="Ужин сегодня">
    <h2>Ужин сегодня</h2>
    <time dateTime={date}>{date.split('-').reverse().join('.')}</time>
    {!current ? <p role="status">Проверяем сегодняшний ужин…</p>
      : current.error ? <div role="alert"><p>Не удалось загрузить сегодняшний ужин.</p>
        <button type="button" onClick={() => refresh(previous => previous + 1)}>Повторить</button></div>
      : !recipe || !dinner ? <p>На сегодня ужин ещё не запланирован.</p>
      : <><h3>{recipe.title}</h3>
        {stale && <p className="fp-note" role="status">Состав или ограничения семьи изменились. Проверьте меню перед готовкой.</p>}
        <ul className="fp-portions">{Object.entries(dinner.participantShares).map(([id, share]) => <li key={id}>
          <strong>{roster?.profiles.find(profile => profile.id === id && profile.active)?.displayName ?? 'Участник семьи'}</strong>
          <span>{recipe.output ? `${recipe.output.basis === 'estimate' ? '≈ ' : ''}${prettyQuantity(recipe.output.grams * share)} г готового блюда` : `${prettyQuantity(share)} базовой порции`}</span>
        </li>)}</ul></>}
    <div className="fp-actions"><button className="fp-primary" type="button" onClick={onMenu}>Открыть меню семьи</button>
      {editorDate === date && <button type="button" onClick={onShopping}>Общие покупки</button>}</div>
    {editorDate !== date && <p className="fp-muted">В редакторе открыта другая дата. Черновик сохранён; для покупок на сегодня выберите сегодняшнюю дату в меню.</p>}
  </section>;
}
