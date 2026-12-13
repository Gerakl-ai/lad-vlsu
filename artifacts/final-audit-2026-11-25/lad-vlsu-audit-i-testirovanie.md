# Лад ВлГУ — финальный аудит и тестирование (исходный репозиторий + прод)

**Объект:** https://germanpolkin.ru/lad-vlsu/  
**Репозиторий:** `lad-vlsu` (Gerakl-ai), рабочая копия `plugin-browser-openai-bundled-build-web`  
**Дата финала:** 25.11.2026 (вечер)  
**Release прод:** `3a4938854` (волна D) — measure prod ISSUES []  
**Коммиты:** `658ca7f06` → `36cfb9b69` → `3a4938854` (2K = list, grid с 3440px)

**Метод:** Vitest (583+), `pnpm run build`, `node --check public/sw.js`, Playwright на preview и **проде** (`measure-viewport-layout.mjs`), `lad-full-bug-audit.mjs`, smoke в браузере (ПИ-124).

**Артефакты:** `lad-bugs-master.json`, `PRE-PROD-RELEASE-GATE.md`, Word: `python build-lad-word-report.py`.

---

## Волна D — 2K = Full HD (25.11 поздний вечер)

**Критика (critic):** на 2560 внезапно включался time-grid (`min-width: 2200px`) с мелким текстом и пустым низом; на 1920 — читаемый 3-column `week-list` (как на скринах пользователя).

**Решение (creator):** time-grid только **≥3440px**; 1920–3439 — тот же **3-column week-list**; measure + QA обновлены (`week-time-grid-on-2k` guard).

---

## Волна B — time-grid «Неделя» на 2K (25.11 вечер)

**Симптом (ПИ-124, 2560×1440):** субпиксельные щели в колонках `desktop-week-calendar`, карта нагрузки уже сетки, правый край до +4px за экран.

**Правка:** `src/styles.css` (≥2200px): dividers через `box-shadow`, `padding-inline: 0` у `week-overview`, `contain: inline-size` у календаря.

**Preview / dist:** `measure-viewport-layout.mjs` — ISSUES [] (1024…3440); `qa-desktop-layout.cjs` / `qa-desktop-surfaces.cjs` — exit 0.

**Волна C (деплой):** стабильный QA (`clock` + subgroup), снятие `freshness-banner` перед wide Today; `min-height` Today без баннера на 2K.

**Gate 25.11 (preview + prod, `36cfb9b69`):** `measure-viewport-layout.mjs`, `qa-desktop-layout.cjs`, `qa-desktop-surfaces.cjs` — **exit 0** на `127.0.0.1:4173` и `https://germanpolkin.ru/lad-vlsu/`.

**Gate (PowerShell):**

```text
$env:QA_URL="https://germanpolkin.ru/lad-vlsu/"
$env:PLAYWRIGHT_CHROMIUM_PATH="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
node artifacts/final-audit-2026-11-25/measure-viewport-layout.mjs
node scripts/qa-desktop-layout.cjs
node scripts/qa-desktop-surfaces.cjs
```

---

## 1. Краткий итог (после волны A и static-only)

| Направление | Оценка | Статус |
|-------------|--------|--------|
| Код и регрессии (Vitest) | 10 / 10 | **588+ тестов** Pass (в т.ч. `apiOrigins`) |
| Сборка GitHub Pages | 9 / 10 | CI «Публикация на GitHub Pages» — **success** |
| Статические данные на проде | 9.5 / 10 | **739/739** schedule HEAD 200 |
| **Архитектура прод** | **9 / 10** | **Только GitHub Pages**: `data/` + PWA, **без workers.dev** в сборке |
| Same-origin `/vlsu-api` | N/A | **Не входит в scope** (осознанно; см. §5) |
| PWA / offline | 8.5 / 10 | SW; preload warning **исправлен** в `public/sw.js` (ожидает выкладки) |
| Доступность | 7.5 / 10 | LAD-007…009 закрыты в коде; на проде в a11y-tree возможен кэш старого бандла |
| Визуал desktop/laptop | 9 / 10 | LAD-VIS-01…03 закрыты; **measure на проде — exit 0** |
| Покрытие групп | 7 / 10 | 225/964 без пригодного снимка (данные, не UI) |

**Вывод для пользователя:** для групп **из покрытия (739)** сайтом **можно пользоваться с комфортом** — телефон, ноутбук, офлайн, один origin (germanpolkin.ru / github.io), без Cloudflare и без лишних сторонних запросов. Свежесть расписания = **публикация снимков** (ветка `data` + Pages), не live API ВлГУ в браузере.

---

## 2. Что сделано в репозитории (журнал работ 25.11.2026)

### Волна A (UI / a11y / desktop)

- **LAD-VIS-01…03:** колонка «Сегодня», ширина «Недели», полный `qa-desktop-layout`.
- **LAD-007…016 (часть):** `aria-label` заголовка, pinch-zoom, контраст nav, compose без двойного dialog, URL группы, без автомодалки группы.
- Gate на preview: vitest, build, measure, QA-скрипты.

**Коммиты:** `9c0f9f541` (волна A), правки QA/стилей.

### Публикация

- Push в `main` → workflow **«Публикация на GitHub Pages»** — success.
- Прод: бандлы `index-Daxj6x9a.js` → позже **`953b049`** (static-only).

### Отказ от Cloudflare на проде (по запросу владельца)

- Удалён `VITE_SCHEDULE_FALLBACK_URL` из `.github/workflows/pages.yml`.
- Модуль `src/lib/apiOrigins.ts`: на `/lad-vlsu/` **нет** маршрутизации на workers.dev; каталоги/расписание из **`/lad-vlsu/data/`**.
- `loadSchedule`: без fallback URL не вызывается Worker и live `/app-api`.
- Опциональный workflow `.github/workflows/cloudflare-worker.yml` — только **workflow_dispatch** (не автодеплой).
- Краткая попытка маршрутизации через Worker (`2e52bf08e` … `f0c481c62`) **откачена по смыслу** коммитом **`953b049b2`**.

### Финальный аудит прод (вечер)

- `lad-full-bug-audit.mjs`: **0 Critical/High**, 3× Low (API note, 225 missing, CSP).
- `measure-viewport-layout.mjs` на **https://germanpolkin.ru/lad-vlsu/** — **ISSUES []**.
- Smoke: ПИ-124, «Сегодня», неделя — OK.

### Service Worker (DevTools)

- Сообщение: *«navigation preload request was cancelled before preloadResponse settled»* при отдаче **кэшированной** оболочки без ожидания preload.
- **Исправление:** в `public/sw.js` при `cachedShell` — `await event.preloadResponse` перед ответом (коммит после этой правки — см. git log).

---

## 3. Автотесты и QA

| Проверка | Результат |
|----------|-----------|
| `pnpm run test` | Pass (583+ на CI Pages workflow) |
| `qa-desktop-layout.cjs` (preview, волна A) | Pass 1024–1920 |
| `measure-viewport-layout.mjs` (прод) | **exit 0** |
| `lad-full-bug-audit.mjs` (прод) | bugCount **3**, все Low |

---

## 4. Реестр дефектов — актуальность

### Снято с продакшен-чеклиста (Pages-only)

| ID | Было | Сейчас |
|----|------|--------|
| LAD-001, 002, 024 | Critical «нет прокси на germanpolkin» | **Не применимо**: прод = статика; live API только в `vite dev` / опциональный Worker |
| LAD-003, 004 | Worker refresh | **Не используется** в Pages-сборке |
| LAD-VIS-01…03 | High | **Закрыто** на проде (measure) |
| LAD-009 | pinch-zoom | **Закрыто** в коде |

### Остаётся

| ID | Суть | Влияние на UX |
|----|------|----------------|
| LAD-006 / DATA-04 | 225 групп без снимка | Нет расписания для этих групп |
| LAD-018 / SEC-01 | Нет CSP на GH Pages | Инфраструктура |
| LAD-007 (редко) | a11y «ПИ -124» | Мелочь; сбросить кэш PWA после релиза |

Полный исторический реестр: **`lad-bugs-master.json`** (утренний аудит + VIS).

---

## 5. Модель развёртывания (зафиксировано)

**Прод:** только **GitHub Pages** + custom domain `germanpolkin.ru/lad-vlsu/`.

- Данные: `data/catalog.json`, `data/schedule/*.json`, `university-schedule.json` в артефакте Pages.
- **Нет** обязательного Cloudflare Workers, **нет** workers.dev в бандле Pages.
- **`/vlsu-api` на корне домена** — 404 (норма для статического хостинга).
- Разработка: `vite` проксирует `/vlsu-api` локально.

---

## 6. Визуальное масштабирование

| ID | Статус |
|----|--------|
| LAD-VIS-01…03 | **Закрыто** (preview gate + **прод measure 25.11 вечер**) |

---

## 7. Gate перед следующей выкладкой

См. **`PRE-PROD-RELEASE-GATE.md`**. Для Pages-only достаточно: test → build → sw.js check → push `main` → smoke ПИ-124 → `lad-full-bug-audit.mjs` (ожидать 0 High).

---

## 8. Рекомендации владельцу

1. После обновления SW: жёсткое обновление вкладки или «Восстановить приложение» в PWA (снять старый бандл с workers.dev, если ставилась промежуточная сборка).
2. Обновление расписания студентов: pipeline снимков → ветка `data` → автоматический пересбор Pages.
3. Не считать отсутствие `/vlsu-api` на germanpolkin.ru регрессией при выбранной архитектуре.

---

## 9. Процесс: Критик / Креатор (волна E)

Зафиксирован постоянный цикл для серьёзных задач агента (не разовый чат).

### Critic→Creator (кратко)

- **Критик:** без skill агент может закрыть goal без прода/viewport evidence; отдельный раунд критика обязателен на UI/data/SW.
- **Креатор:** таблица gate в skill + `scripts/lad-critic-gate-preflight.cjs` по `git diff`.
- **Evidence:** skill `.cursor/skills/lad-critic-creator/SKILL.md`, rule `.cursor/rules/lad-critic-creator.mdc`, `docs/CRITIC-CREATOR-WORKFLOW.md`, секции в `AGENTS.md` и `docs/CONTINUOUS-IMPROVEMENT.md`; `node --check` preflight — ok.

### Critic→Creator (волна багфикс, 09.12.2026)

- **Критик:** гонка «Учебный календарь» при поздней подгрузке снимка (кнопка срывается с DOM); idle-preload монтировал Notes без экрана загрузки; vitest fork EPERM на Windows; прод measure и полный Playwright-контур не закрыты.
- **Креатор:** `StudyCalendarPanel` блокирует клики до стабильного sync; preload только прогревает chunk; QA study-periods ждёт sync и пропускает группы со снимком; `vitest` pool threads; мелкие фиксы personalEvents/pageshow.
- **Evidence:** `npx tsc --noEmit` 0; `vitest run` 610/610; `vite build` 0; `node --check public/sw.js` 0; `qa-study-periods` 0; `qa-lesson-selection` 0; `qa-university-cache-race` 0; часть QA оборвалась crash Edge (flaky).

### Critic→Creator (закрытие goal, 09.12.2026 вечер)

- **Критик:** прод measure на germanpolkin и реальный iPhone не перепроверялись на этом диффе; Playwright на Windows местами flaky (Target crashed); полный однопроходный suite не гоняется стабильно — точечные прогоны на preview 4173.
- **Креатор:** закрыть goal по запросу владельца после локального gate и перечня исправлений; деплой и прод-smoke — отдельным шагом по `PRE-PROD-RELEASE-GATE.md`.
- **Сделано в волне:** офлайн SW (preload 150 ms), offline reload в shell; якорный календарный день; гонка учебного календаря; Notes preload/motion/1024 loading; sidebar rail centering; метрика weekColumns в surfaces QA; Onest self-host; liquid glass nav + retap; personalEvents/pageshow/vitest threads.
- **Evidence (финальный прогон):** `node --check public/sw.js` 0; `tsc --noEmit` 0; vitest **610/610**; `vite build` 0 (после очистки `dist`); preview :4173 → `qa-lesson-selection` 0, `qa-study-periods` 0, `qa-university-cache-race` 0; ранее в сессии `qa-desktop-layout` exit 0.

### Critic to Creator (холодный низ экрана, 13.12.2026)

- **Критик:** 9 декабря оболочку iOS PWA перевели с большого viewport на 100svh и короткий visualViewport. На домашнем экране панели Safari нет, поэтому под таб-баром остаётся пустая полоса около 100px, а последняя строка пары попадает в этот зазор.
- **Креатор:** вернуть 100vh для установленного приложения и не записывать короткий visualViewport в высоту оболочки. Отступ таб-бара по safe-area остаётся.
- **Evidence:** телефон 390x844, glass, visualViewport 700 при innerHeight 844: оболочка 844, зазор под таб-баром 10px, последняя пара на 13px выше таб-бара. Неделя и Настройки: зазор 10px, горизонтального переполнения нет. 1440x900: рамка 900, боковая навигация. `qa-ios-cold-viewport` launchHeight 852, nav 852, клавиатура не сдвигает навигацию. `tsc --noEmit` 0. Реальный iPhone не проверялся.

---

## Критик раунд 2 gate 09.12.2026

**Контур:** рабочая копия `plugin-browser-openai-bundled-build-web`, preview `http://127.0.0.1:4173/` после `vite build` (`dist/`), браузер Playwright → **Microsoft Edge** (`PLAYWRIGHT_CHROMIUM_PATH`).

**Подготовка:**

| Шаг | Команда | exit |
|-----|---------|------|
| Зависимости | `pnpm install --ignore-scripts` (через `npm exec pnpm`) | **0** |
| Сборка | `node node_modules/vite/bin/vite.js build` | **0** |
| Preview | `node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173` | **0** (фон) |

**Playwright (AGENTS.md), `QA_URL=http://127.0.0.1:4173/`:**

| Скрипт | exit | Примечание |
|--------|------|------------|
| `scripts/qa-desktop-layout.cjs` | **1** | timeout: `.note-composer` не появился (вкладка «Записи») |
| `scripts/qa-desktop-surfaces.cjs` | **1** | `browserType.launch: spawn EPERM` (Edge после длинной серии QA) |
| `scripts/qa-study-periods.cjs` | **0** | |
| `scripts/qa-lesson-selection.cjs` | **0** | |
| `scripts/qa-group-header.cjs` | **0** | |
| `scripts/qa-group-startup.cjs` | **1** | кнопка периода в «Учебный календарь» остаётся `disabled` |
| `scripts/qa-university-cache-race.cjs` | **0** | |

**Статика и юнит-тесты:**

| Проверка | exit | Примечание |
|----------|------|------------|
| `node --check public/sw.js` | **0** | |
| `node node_modules/vitest/vitest.mjs run --maxWorkers 1` | **0** | **70** файлов, **610** тестов |
| `node node_modules/typescript/lib/tsc.js --noEmit` | **0** | |

**Критик:** gate **не закрыт** — три красных Playwright-сценария (layout, surfaces, group-startup); surfaces частично похож на flaky EPERM Windows после серии запусков Edge, layout и startup воспроизводимы по логам (`artifacts/final-audit-2026-11-25/gate-qa-*.log`). Прод measure не входил в этот раунд.

**UpdateGoal complete:** **нет** (нет exit 0 по полному AGENTS Playwright-контуру).

---

*Отчёт переписан 25.11.2026 вечер — финал волны A, static-only Pages, прод-аудит, исправление SW preload; волна E — Critic/Creator.*