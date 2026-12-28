# Совместимый артефакт отката

## Совместная проверка веток от 28.12.2026

Для кандидата C обязателен формат 2 и полный набор миграций 0021–0025.
Миграции 0022–0024 относятся к Stripe и лимитам хранения. В архиве B3
`b8babb13200a95827b7495769a15151bb4c1c7de` семейная миграция сохраняет имя
`0022_family_planning.sql`. В C её имя — `0025_family_planning.sql`.
Проверка отката сравнивает семейный SQL побайтно. Для общей миграции 0021
допустима разница в окончаниях строк CRLF и LF. Схему для локальной D1
берут из кандидата C. В ходе отката сервер B3 работает на этой же схеме.
Использовать старый набор миграций B3 для развёртывания нельзя.
B3 проверяет откат семейного меню на локальной D1. Он предшествует поддержке
Stripe и очистке платёжных данных. Для отката рабочего сервера с платежами
нужна версия, поддерживающая обе функции.

Ниже сохранены результаты прежних проверок с первоначальными номерами.

## Локальный pin B3, 23.10.2026

После добавления prefix guards выбран fence-aware B3
`b8babb13200a95827b7495769a15151bb4c1c7de`, tree
`f1e221c0bfec4857a4658b34d0f3c0416d1f83f5`. Он сохраняет контракты B2,
DOMPurify3.4.17 и добавляет атомарный create/join adapter. Его исходные unit/types/
guards/builds и56 compiled local-D1 cases приняты отдельно. C25
`f5f3d635f0cd827eb245131bcb733d9071578e83` фиксирует новый pin в CI/PWA fixture
и прошёл1695 unit/234файла, types/guards/builds. Совместная упаковка полных
архивов (`ff-family-prepare-c43eaf154fd0`), HTTP C25→B3→C25
(`ff-family-http-99be0cff12de`:50запросов) и штатный rollout
(12запросов/7групп) PASS. Native WebKit rollback2/2
(`ff-family-e2e-9c667f0b825c`) и fresh install1/1
(`ff-family-e2e-9598d3a341e2`) PASS, workers1/retries0, исходные assertions
и timeouts сохранены. Target PID0, network/resources и source Git blob
до/после проверены parent. B3 на момент снимка ещё не опубликован.

Полные архивы этой пары: B3 SHA256
`4186c8473621f2e2ebfcbc323433ed7ec5a86833b17bb6e14c205a6933b4f3ef`,
C25 SHA256 `2ca097ba1e20b9d43923ccc4205dd9aae21952ff3efc8002977dd5f057b88c54`.
Это локальная приёмка точных артефактов; будущий MD-only commit и новый CI
не получают этот PASS автоматически. Отдельный previous fresh install
`ff-family-e2e-c8b5fb161fa4` сохранён как infrastructure FAIL: доверенный parent
потерял stdin при перезапуске tool service, promotion не выполнен.

Прежние B2 `a6b2048` и его успешные проверки ниже — история пары до prefix
guards. B2 без token protocol не принят как writer rollback после установки
этих guards. Runtime не устанавливает DDL; отдельные installer/receipt,
lifecycle/drain, backup и live согласование остаются обязательными.

## Ограничение локальной ветки family-first, 23.10.2026

Новый [planningV1](family-planning.md) требует0022, совместимого reader, family format marker и архива. Откат должен понимать эти данные и IDB v3; прежний main fa08eaf1 не является совместимым rollback после новой записи. Первоначальный аудит был локальным. Последующим отдельным разрешением владелец поручил исправления и выпуск на рабочем сайте; приёмочные gates и защита main сохраняются. [Порядок выпуска и миграции](family-planning-release.md) отделяет подготовку от выполненных действий.

### Контракт упаковки 0022 и обязательный bridge

Подготовлен исходный код поддержки двух отдельных контрактов. Исторический
manifest format 1 / IDB 3 / D1 0021 сохраняется. Для 0022 используется format 2:
`compatibility.familyPlanning` содержит `schemaVersion:1`, `formatMarker:1`,
`archiveColumn:"legacy_menu_json"`, `purchaseCas:1`,
`accountCleanup:"family_dining_profiles"`. Проверяются точный набор полей,
наличие миграций 0021/0022 и полная прежняя SHA-256 inventory. Это декларация
контракта исходного SHA, а не доказательство совместимости worker.

**Назначен кандидат 0022 bridge B `a6b2048bb94b4550013662b18c778f88b785798d`.**
Это новый dependency-only commit поверх сохранённого B `246a2d7`: DOMPurify
обновлён до 3.4.17. Старый B и его результаты не переписываются; прежний HTTP
PASS не считается приёмкой новой пары. Полные B/C собираются и проверяются заново.
Его runtime/HTTP/PWA приёмка обязательна; назначение SHA не означает её успех.
`fa08eaf1` и
`98d4910` имеют контракт 0021: они не валидируют canonical day1 и не очищают
новую таблицу private profiles. Проверка намеренно отказывает паре
candidate0022/retained0021. Подмена поля manifest и повторная сборка текущего
кандидата под видом собственного rollback также не являются приёмкой.

Совместимый отдельный reviewable commit **B** содержит:
миграция 0022, domain/validator и guarded planning/purchase CAS, canonical
reader и архив, format-marker barriers, dining membership/профили,
export и member/owner account cleanup; клиент сохраняет IDB v3 и понимает
структурированные intents/`mutationKind` в validation/sender. B основан на
прежнем локальном кандидате tree a054 с узким hook/cache overlay: новые
selectionDraft/selectionRecovery и явный пустой выбор не теряются при возврате.
Его UI сохраняет известные прежние неудобства. Исправленный клиент C — другой
tree и commit. Отдельная production-установка B не нужна: для приёмки
требуется сохранённый полный B и настоящий переход C→B→C.

Нужно сохранить **полный** B:
клиент/SW/Pages Worker архив и затем проверить C → сохранённый B → C на одной
локальной D1. Скрипт принимает точный предварительно упакованный кандидат,
поэтому больше не требует подменять проверяемый tree текущим HEAD:

```text
npm run release:build -- --source <B-full-immutable-SHA> --output D:/FitFocus-artifacts/bridge-B
npm run release:build -- --source <C-full-immutable-SHA> --output D:/FitFocus-artifacts/candidate-C
npm run release:check -- D:/FitFocus-artifacts/bridge-B --retained-source <B-full-immutable-SHA> --candidate D:/FitFocus-artifacts/candidate-C
```

Без `--candidate` сохраняется прежнее поведение: сборка неизменяемого HEAD.
Для 0022 `--retained-source` обязателен; B и C должны различаться, миграции
должны совпадать побайтно. База берётся из source.tar самого кандидата,
применяются 0021 и 0022. Прежние HTTP assertions для weekly/personal canonical
generation, guards, empty canonical и сохранности legacy остаются обязательны.
Дополнительно выполняются preview и day1 commit текущим worker, перезапуск
неизменённого retained worker, canonical reader/archive, отказ plain downgrade,
member purchase CAS (rice 250 г и ручная строка в штуках), owner planning CAS,
stale/session/owner отказы, возврат кандидата с новым CAS и cleanup private
данных участника и managed профилей владельца. Для owner cleanup только в
синтетической локальной D1 семья предварительно деактивируется согласно
существующему требованию удаления аккаунта. Current-client serializer и
projection компилируются из проверенного candidate source.tar.

Эта HTTP-проверка не запускает React, настоящий SW или IDB sender. Прежние
retained browser/PWA gates не отменяются; им тоже нужно передать именно B и
добавить structured pending/conflict сценарии. Прежний `98d4910`
нельзя использовать после structured-записей. Текущий workflow и native
fixture теперь указывают отдельный B `a6b2048`; HTTP gate требует этот exact SHA.
Исторический v2 forward/import сценарий и format1 validation сохраняются.
Пока новые HTTP/PWA gates не прошли, 0022 release gate остаётся закрыт.
Результаты каждого запуска основной исполнитель фиксирует с точным tree/SHA.

Обновлено: 12.10.2026. Компонент добавляет упаковщик, npm-команды,
browser/HTTP-проверки и CI-хранение; ветка `fix/durable-outbox`.
Точная база — `98d49101e15ad652e1960381ce00e00e8dac0d44`,
с поправкой первого SW-клиента и удалением неиспользуемого Google SDK.

Новый сохранённый архив проверен локально: 82 файла; 28/28 browser-сценариев,
семь конфигураций, workers=1/retries=0, 13,2 мин. HTTP/D1-переход
`bd763ece5897e5718eb05dd6567bb986f3a34f45` → этот архив прошёл 23 запроса
на одном локальном origin/D1. Server functions/migrations SHA одинаковы;
это проверка сохранённого release, а не изменения серверных алгоритмов.
Компонент опубликован в `bd763ec`; поправка workflow — в `5b90249`.
Его [CI](https://github.com/Michael-edel/FitFocus/actions/runs/38249434753) завершился success:
1053 unit / 194 файла; browser — 361 passed / 1 flaky / 9 skips.
HTTP/D1-проверка прошла 23 запроса, архив и browser diagnostics загружены.
Скачанный rollback ZIP проверен по digest, inventory `.tar` — 82 файла.
WebKit fresh rollback install прошёл с retry после access-control ошибки
`/api/family/menu/state`; в preview один `ECONNREFUSED`. Прежний Firefox
timeout также не объяснён. Staging и выпуск не подтверждены.

Последующий [CI `3bf595f`](https://github.com/Michael-edel/FitFocus/actions/runs/38252938795) завершился success:
1053 unit / 194 файла; 362 browser passed / 9 skips, 15,8 мин, без flaky
в summary, один preview ECONNREFUSED на `/api/family`. HTTP/D1 — 23 запроса,
merge-кандидат `a33ed5f5af1bee055f64d92ae04d86c0bbb3803d` → `98d4910`.
Архив ID [11749801093](https://github.com/Michael-edel/FitFocus/actions/runs/38252938795/artifacts/11749801093)
и browser diagnostics ID [11750405380](https://github.com/Michael-edel/FitFocus/actions/runs/38252938795/artifacts/11750405380)
загружены (metadata проверены); локально ниже скачан и проверен именно архив
предыдущего run `5b90249`. Зелёный MD-прогон не устраняет прежнюю нестабильность.

Прежний архив `574de76` сохранён для диагностики и не принят:
оба его полных прогона дали 26/28 из-за внешнего SDK/предыдущего trace race.
История сохранена в [журнале](stabilization-progress.md).

## Артефакт из CI

Проверен run [38249434753](https://github.com/Michael-edel/FitFocus/actions/runs/38249434753), head `5b90249`, job 114812141481,
terminal success. HTTP-check выполнялся на PR merge-кандидате
`61bd073b4c5fe22fe5e80aac7e36227815e73235` → retained source
`98d49101e15ad652e1960381ce00e00e8dac0d44`, одном локальном origin/D1.

- [Rollback artifact](https://github.com/Michael-edel/FitFocus/actions/runs/38249434753/artifacts/11748940847):
  `fitfocus-rollback-98d4910-38249434753-1`, ID 11748940847,
  ZIP 3 890 931 байт; expires 10.01.2027 по metadata GitHub.
- ZIP SHA-256 (совпала с GitHub digest):
  `00ce587920b50a243e3fe2b0538aa4fdaf09355735d6fce68cb25e814b03c7c5`.
- SHA-256 содержащегося `.tar`:
  `2fc554c80227cd86e3afb9747bfff440a07fadea233cbea0f5328d11d8e4b959`.
- Manifest: source `98d4910`, builtAt `2026-10-12T12:34:27.253Z`,
  Node v24.21.0, Wrangler 4.149.0, IDB 3 / D1 0021.
- [Browser diagnostics](https://github.com/Michael-edel/FitFocus/actions/runs/38249434753/artifacts/11748676231):
  ID 11748676231, ZIP 58 532 184 байта; expires 26.10.2026.

Rollback ZIP скачан через GitHub connector, digest сверена, `.tar` извлечён
в отдельную внешнюю папку и проверен командой:

```text
node scripts/release-artifact.mjs --verify "C:/Users/User/Documents/Codex/2026-09-17/yf/outputs/fitfocus-rollback-ci-38249434753/release"
```

Результат: `Verified 98d49101e15ad652e1960381ce00e00e8dac0d44: 82 files`.
Этот CI-архив отличается от прежней локальной сборки (Node v24.19.0);
их хеши и байты не отождествляются. Скачивание и hash inventory не закрывают
flaky WebKit, реальные устройства или staging. Browser ZIP также скачан, его SHA-256 совпала с GitHub digest. Извлечён
trace desktop-webkit fresh install: pageerror старого sender возник после
нажатия обновления, до окончания reload. Проверка с удержанным native PUT
локально прошла, но CI-ошибка не воспроизведена и не считается устранённой.

## Что сохраняется

`scripts/release-artifact.mjs` берёт исходники через `git archive` точного
40-символьного commit SHA, собирает Vite/PWA и компилирует все Pages Functions
через закреплённый Wrangler 4.156.1. Артефакт содержит:

- `dist/`: клиент, настоящий SW, `_headers`, `_routes.json`,
  скомпилированный Pages Worker `_worker.js/index.js` и остальные assets;
- `source.tar`, исходный `package-lock.json`, `wrangler.toml`, миграции;
- `release.json`: исходный SHA, инструментальная среда, контракт IDB v3 / D1 0021,
  размер и SHA-256 каждого сохраняемого файла.

Рядом создаётся `.tar` всего артефакта. Исходники рабочего дерева,
`node_modules`, локальные `.env` и `.dev.vars` в него не копируются.
Публичные Vite-параметры сборки берутся из среды; перед staging нужно
подтвердить соответствие OAuth client IDs целевой среде. Секреты, bindings
и данные базы остаются настройкой проекта Cloudflare.

Упаковщик отказывается перезаписывать существующий результат или писать
внутрь исходного checkout. Проверка отклоняет недостающие, лишние, изменённые
файлы и symlink/junction. Контрольные суммы обнаруживают повреждение или
смешение файлов; совместимость подтверждается выполнением сценариев ниже,
а происхождение — проверенным SHA и CI выбранного артефакта.

## Подготовка и проверка

Требуются Node.js 24, зависимости из `npm ci`, Git и tar. Выберите новый
каталог вне репозитория; пример для Windows:

```text
npm run release:build -- --source 98d49101e15ad652e1960381ce00e00e8dac0d44 --output D:/FitFocus-artifacts/rollback-98d4910
npm run release:verify -- D:/FitFocus-artifacts/rollback-98d4910
npm run release:check -- D:/FitFocus-artifacts/rollback-98d4910
```

Сборка использует зависимости сохранённого lockfile; установленный набор
переиспользуется только при совпадении lockfile. Исторический пример ниже
относится к IDB v3 / D1 0021; для 0022 применяется отдельный контракт и bridge
из начала документа.
`release:check` собирает текущий HEAD из Git и запускает два настоящих локальных
Pages Worker по очереди на одном origin и одной D1: сначала кандидат,
затем неизменённый worker из артефакта. Он не разворачивает код в Cloudflare
и не обращается к удалённой D1. Синтетические аккаунты и локальная конфигурация
создаются в отдельном temp-каталоге; логи сохраняются там же. Проверяется
распаковка сохранённого `.tar`; его manifest и файлы должны совпадать
с исходным артефактом.

## Какие гарантии проверяются

HTTP-сценарий оставляет legacy меню/покупки с отличающимися значениями,
принимает новые canonical profile/family поколения, затем перезапускает сервер
из артефакта. Проверяются canonical readers, личная и семейная проекции,
новый CAS и конфликт, account/session и owner guard, отказ старых writers,
пустые canonical поколения без legacy fallback и сохранность старых строк.

`e2e/pwa-rollback.spec.ts` использует собранный клиент артефакта, настоящий SW
и native HTTP API-фикстуру. Клиент кандидата создаёт pending либо conflicted
family intent, сохраняет профиль и IDB-маркеры ledger/quarantine. После
явной активации rollback SW проверяются загрузка именно JS артефакта,
IDB v3, opId/payload/remote snapshot, профиль, маркеры и auth-fence.
Pending доставляется v3-aware sender после восстановления API; введённый
`Retry-After: 20` сохраняется через откат. Бюджет ожидания теста выводится
из persisted `nextAttemptAtMs`/lease, HTTP-время приёма не раньше deadline.
Production claim/retry не изменяются. Conflicted сохраняется для разрешения
пользователем. Обе открытые вкладки
переходят на JS артефакта. Отдельный `e2e/pwa-rollback-install.spec.ts`
проверяет первую установку самого rollback-клиента и его последующее
явное обновление до кандидата с сохранением pending family intent.
IDB-маркеры проверяют
сохранность stores; они не доказывают runtime legacy-импорт или владельца.
Временная общая подмена GIS через page.route удалена: SW-запросы обходили
её, и повторный полный прогон снова упал. В `98d4910` лишний SDK удалён
из HTML. Rollback-тесты проверяют отсутствие Google-запросов
без подмены SDK. Только исторический v2-клиент forward-теста сохраняет
подмену внешнего SDK до первого SW control; старые app/SW bytes неизменны.
Assets приложения, SW и HTTP API не перехватываются. Это не проверка OAuth.
После явной активации тест ждёт навигацию и load обеих вкладок до чтения DOM;
сам click не ждёт навигацию, чтобы trace не снимал новый DOM до загрузки CSS.

Сценарий также воспроизвёл дефект первого SW-клиента: Workbox помечал
его первоначальную регистрацию как install, поэтому замена controller
не приводила к reload. Текущая регистрация отслеживает реальную смену
controller: первое управление не перезагружает форму, замена worker
перезагружает вкладку. Установка нового worker сама не активирует его;
сохраняется предупреждение [сохранить все вкладки](pwa-updates.md).
Поэтому `8d32f12` сохранён только для отрицательной диагностики первой
установки. `574de76` содержит исправление reload, но не принят из-за SDK;
следующая база `98d4910` сохраняет поправку регистрации и удаляет SDK.

## Хранение и использование

Браузерный HTML-отчёт и `test-results` сохраняются независимо от исхода E2E
на 14 дней. Это диагностика, а не принятый rollback artifact. У run `98d4910`
trace-артефакты отсутствовали; новое хранение не восстанавливает старый trace.


Workflow готовит baseline-артефакт перед browser-тестами. После успешных E2E
и HTTP-проверки он сохраняет именно проверенный `.tar` через
`actions/upload-artifact@v7.0.2` на 90 дней. Это не бессрочное хранение:
перед выпуском скачайте выбранный архив и сохраните его отдельно вместе
с SHA, run ID и результатами приёмки. Повторная сборка может отличаться
по времени и хешам; откат выполняют из сохранённого проверенного архива.

После распаковки в новый каталог выполните `release:verify`, подтвердите
Pages runtime/bindings и публичную конфигурацию, пройдите staging smoke.
Pages использует скомпилированный `_worker.js` из output directory;
[официальный формат](https://developers.cloudflare.com/pages/functions/advanced-mode/).
Порядок Pages/D1-настроек описан в
[документации Cloudflare](https://developers.cloudflare.com/pages/functions/wrangler-configuration/).
В этом компоненте deploy и переключение production не выполняются.

При откате оставьте IDB v3, canonical SQL-таблицы, triggers, legacy-источники
и pending/conflicted операции. Не выполняйте down-migration или очистку
хранилищ. Клиент v2 и reader только прежних weekly_menu_items для отката
после новых canonical записей несовместимы.

## CI mock-фикстуры aefc463

[Run 38256100623](https://github.com/Michael-edel/FitFocus/actions/runs/38256100623)
и job 114834593231 завершены success; head
`aefc46320de11b83ffdb274e7dae1a911e69612e`.
1053 unit / 194 файла, 362 browser passed / 9 skips, без flaky/proxy-ошибок.
HTTP/D1: 23 запроса, кандидат `218d47eba96720d3079c966ec71a4a37bbd5030c`
→ retained `98d49101e15ad652e1960381ce00e00e8dac0d44`.

| Артефакт | GitHub ID | ZIP bytes | SHA-256 ZIP | Срок хранения |
|---|---|---|---|---|
| fitfocus-browser-38256100623-1 | 11751831312 | 53953602 | b3878851be33b294bec59c58f41749062247adf55d2f89541d69153674d66604 | 26.10.2026 13:53:24 UTC |
| fitfocus-rollback-98d4910-38256100623-1 | 11751596969 | 3888249 | b1f60fd266a7682491498dbb1cb57fe541c1bc2b39d26b1f03f099aeb817622e | 10.01.2027 13:30:02 UTC |

Проверены завершение run/job, логи и metadata загрузки. Эти ZIP не скачивались
в рамках данной сверки; digest из metadata не объявляется локальной проверкой
их содержимого. Ранее скачанный архив `5b90249` остаётся отдельным артефактом.
Этот CI не содержит последующего preview-origin компонента и не подтверждает deploy.

## CI preview-origin 076f4ac

[Run 38261672999](https://github.com/Michael-edel/FitFocus/actions/runs/38261672999),
job 114853979454, завершился success на head
`076f4aca8e9855bb328a3fe695cb0bcd085ddd6f`: 1053 unit / 194 файла,
383 browser passed / 9 skips. HTTP/D1 прошёл 23 запроса, candidate
`8a2a9e9525799d76403c07aeeb5b4463900c3aa8` → retained
`98d49101e15ad652e1960381ce00e00e8dac0d44`.

| Артефакт | GitHub ID | ZIP bytes | SHA-256 ZIP | Срок хранения |
|---|---:|---:|---|---|
| fitfocus-browser-38261672999-1 | 11753738236 | 57115503 | aa19f9abc5cc9362c02f2feaa64b5c3744f6901293013b3bea2f0f6aff100a83 | 26.10.2026 14:40:12 UTC |
| fitfocus-rollback-98d4910-38261672999-1 | 11754550614 | 3890891 | f49f990499cd821de18a407030654431b1cbac63eb094ac0d04e2b5f08e74a3a | 10.01.2027 14:16:13 UTC |

Значения взяты из GitHub artifact metadata; ZIP-файлы этого запуска не
скачивались и не проверялись локально. Download digest не заменяет проверку
содержимого. Артефакты предыдущего CI `5b90249` проверены отдельно.

Результаты конкретных прогонов — в [журнале](stabilization-progress.md),
оставшаяся приёмка — в [TASKS](../TASKS.md) и [RELEASE_CHECKLIST](../RELEASE_CHECKLIST.md).
Реальные устройства, OAuth/BFCache, runtime legacy, удалённая D1, staging,
защищённая main и production-выпуск этим локальным компонентом не закрываются.

## CI WebKit PWA update `47da77c`

[Run 38280645353](https://github.com/Michael-edel/FitFocus/actions/runs/38280645353),
job 114917387935, завершился success на head
`47da77cdf6a7a8c72223a914545fa2724ab6263d`: 1053 unit / 194 файла,
383 browser passed / 9 skips, 20,6 мин. В job log нет flaky, preview proxy
errors или ECONNREFUSED. HTTP/D1 прошёл 23 запроса; кандидат
`cf310dd305fd15a957ab24188f40060f3790f9fe` → retained
`98d49101e15ad652e1960381ce00e00e8dac0d44`.

| Артефакт | GitHub ID | ZIP bytes | SHA-256 ZIP | Срок хранения |
|---|---:|---:|---|---|
| fitfocus-browser-38280645353-1 | 11761719261 | 57091750 | 2aa9d8b2c7ffc3d4fe7fa6675b3c039ea0cb54fb4a33a37ff61563e7f581015e | 26.10.2026 17:18:26 UTC |
| fitfocus-rollback-98d4910-38280645353-1 | 11762830605 | 3889665 | 8f872545b63f418aedb0dd00ec8ce8563ac00ce709aac4303c088cf24f805e13 | 10.01.2027 16:54:30 UTC |

Значения взяты из GitHub artifact metadata; ZIP-файлы этого запуска отдельно
не скачивались и локально не проверялись. Эта CI включает delayed native PUT
rollback-test, но не воспроизводит исторический WebKit pageerror. Диагностика
Firefox на той же ветке дала 11/11 повторов как с IDB-логами, так и без них;
причина timeout `076f4ac` остаётся неизвестной.
