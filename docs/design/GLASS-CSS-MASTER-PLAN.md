# План: полная переработка CSS под Apple Liquid Glass

Статус: **фазы A–D в работе** (стек в `src/styles/glass/*`). Опирается на [GLASS-IOS-EXPERIMENT.md](./GLASS-IOS-EXPERIMENT.md) и пресет **NEW** в темах.

## Цель

Сделать визуальную систему ЛАД, где по умолчанию (пресет NEW / будущий `surface: glass`) интерфейс ведёт себя как **iOS 26–27 + Telegram**: жидкое стекло на **хроме**, **materials** на контенте, живой фон снизу — без «glassmorphism 2018», без перегрева телефона.

Не цель: переписать разметку React, трогать data/SW, ломать 1920/2560/3440 desktop без отдельного прохода.

## Текущее состояние (точка А)

| Слой | Файлы | Строки (порядок) | Проблема |
| --- | --- | --- | --- |
| База UI | `src/styles.css` | ~6675 | Монолит: neumorphic тени, `backdrop-filter` на карточках, тёмные градиенты, mobile overrides разбросаны |
| Темы | `src/theme.css` | ~1114 | Пресеты по `data-theme`, дубли токенов с `:root` |
| Заметки / сравнение | `notes.css`, `comparison.css` | отдельно | Свои карточки и blur |
| Glass ветка | `styles/glass/*.css` | ~400 | Отдельные слои chrome/material; `classic-neutralize` глушит blur монолита |

Итог: пресет **NEW** слабо заметен, потому что **~95% визуала** всё ещё из классического `styles.css`.

## Целевая архитектура CSS (точка Б)

### Три слоя (жёстко по Apple HIG)

```
z-index / роль          CSS namespace              Примеры компонентов
─────────────────────────────────────────────────────────────────────
functional (glass)      .lg-chrome, [data-layer=chrome]   topbar, bottom-nav, sheets, FAB, command palette
content (material)      .lg-material, [data-layer=content] hero, timeline, week-map, note-card, settings
environment             .lg-env                          ambient-grid, light-sweep (приглушены под читаемость)
```

Правила (из HIG + [liquid-glass-components](https://github.com/jcm-developer/liquid-glass-components)):

1. **Не** `backdrop-filter` на строках списка, hero целиком, week-map ячейках.
2. **Не** стекло на стекле: внутри sheet — flat fills (`--lg-fill-control`).
3. На мобиле **≤3** стеклянных поверхности одновременно в viewport.
4. **Concentric radius:** внутренний radius = внешний − padding.
5. Стекло = **стек оптики:** tint + rim (inset highlight) + frost (blur), не один blur.

### Файловая структура (после миграции)

```
src/styles/
  index.css                 # @import порядок, classic vs glass ветка
  tokens/
    primitives.css          # spacing, radius, motion, safe-area
    glass-optics.css        # --lg-blur, --lg-tint, --lg-rim, springs
    materials.css           # content fills, separators, grouped lists
    typography.css          # SF/HIG scale, weights, tracking (glass-ios)
  classic/                  # legacy: постепенно сжимается
    ...                     # вынесенные куски из бывшего styles.css
  glass/
    chrome.css              # topbar, nav, sidebar desktop
    sheets.css              # picker, theme, composer, calendar
    content-today.css
    content-week.css
    content-notes.css       # или импорт overrides к notes.css
    content-settings.css
    scroll-edge.css
    a11y-fallbacks.css      # reduced-transparency, contrast, lite, forced-colors
  ambient.css               # общий фон (classic + glass variants)
```

Переходный режим: `html[data-surface-ui="glass-ios"]` импортирует `glass/*`; без атрибута — `classic/*` (текущий вид).

`theme.css` остаётся палитрами `data-theme`, но **только семантические привязки** к `--lg-*` (не дублировать `--theme-panel` в десяти местах).

## Дизайн-токены (единый словарь)

### Оптика стекла

| Токен | Назначение |
| --- | --- |
| `--lg-blur-frost` | 8–12px без refraction |
| `--lg-blur-chrome` | 22–30px regular glass |
| `--lg-saturate` | 1.35–1.5 backdrop |
| `--lg-tint` | opacity заливки 0.45–0.65 |
| `--lg-rim-strong` / `--lg-rim-soft` | верхний и нижний блик кромки |
| `--lg-shadow-float` | тень «плавающей» капсулы |
| `--lg-radius-chrome` | 24–28px tab bar / header capsule |
| `--lg-radius-group` | 12–16px grouped content |
| `--lg-separator` | 0.5px hairline между rows |

### Material (контент)

| Токен | Назначение |
| --- | --- |
| `--lg-material-fill` | плотная заливка 85–92% |
| `--lg-material-stroke` | 1px border |
| `--lg-material-elev-1/2` | тени без blur-стека |

### Motion

| Токен | Назначение |
| --- | --- |
| `--lg-ease-spring` | `linear(...)` или cubic из ios27-ui |
| Длительности | 0.32s navigation, 0.22s sheet — **не** ease-in-out везде |

Тема **NEW** задаёт только **hue** (accent, signal); оптика — от `glass-optics.css`.

## Инвентаризация: что переписать в `styles.css`

Пройти по grep-спискам и пометить **chrome / material / delete**:

| Кластер | Строки (ориентир) | Действие в glass-ветке |
| --- | --- | --- |
| `.topbar`, `.header-*`, `.week-chip` | ~382–600 | chrome: капсула, flat chips внутри |
| `.bottom-nav`, `.nav-selection` | ~4148–4320 | chrome: плавающий dock, убрать neumorphic gradients |
| `.hero-card`, `.hero-sigil` | ~1211–1520 | material + clear glass только sigil |
| `.timeline-*`, `.lesson-row` | ~1836–2000 | material grouped list |
| `.week-map`, `.week-toolbar` | week block | material, inset groups |
| `.group-picker-*`, `.sheet-*` | ~3726+ | chrome sheets |
| `.desktop-command-*` | ~7395+ | glass modal |
| `@media` desktop 1280+ sidebar | ~6242+ | chrome panel |
| `ambient-grid`, `.light-sweep` | ~166+ | env: снизить контраст для NEW |
| Mobile `@media max-width: 560px` ambient | ~5603+ | не дублировать с glass; единый `a11y-fallbacks` |

**notes.css** (~17× backdrop): убрать blur с `.note-card`, перевести на `--lg-material-*`.

## Фазы реализации

### Фаза A — Фундамент (1–2 недели агентной работы)

- [x] Создать `src/styles/` и `index.css`, подключить в `main.tsx` вместо прямого `styles.css` (пока re-export всего старого файла).
- [x] Вынести `tokens/primitives.css` + `glass-optics.css` из experiments.
- [x] `a11y-fallbacks.css`: reduced-transparency, lite, contrast — **один** файл, не размазано по 560px.
- [ ] Gate: сборка, `qa-glass-surface`, classic без `data-surface-ui` — скриншот diff «не сломано».

### Фаза B — Chrome (критично для «вау»)

- [x] Перенести topbar + bottom-nav в `glass/chrome.css`, **удалить** конфликтующие правила из classic ветки при `glass-ios`.
- [x] Sheets + handle + command palette.
- [x] Desktop sidebar как стеклянная колонка.
- [x] Scroll-edge pseudo у хрома (не mask на `.content-scroll`).
- [ ] Gate: 390 / 430 / 874, 4 вкладки, `qa-mobile-glass-perf`.

### Фаза C — Content materials (+ типографика HIG)

- [x] Шкала SF/HIG: `tokens/typography.css`, `glass/typography.css`, `notes-typography.css`, spring `motion-hig.css`.

### Фаза C (материалы) — legacy checklist

- [x] Today: hero, timeline, next-card, date navigator (chips без glass).
- [x] Week: map, toolbar, day blocks.
- [x] Notes: list group + cards.
- [x] Settings.
- [x] Убрать глобальный блок с `backdrop-filter: blur(18px)` на карточках (~1606) для glass-ветки (`classic-neutralize.css`).
- [ ] Gate: `measure-viewport-layout`, desktop QA, контраст текста (выборочно WCAG AA на material).

### Фаза D — Classic cleanup / merge strategy

- [x] Решение: classic остаётся для Ember и старых тем; glass только через **NEW** / `?glass=1`.
- [ ] Дубли `@media` слить в layout/*.css (отложено до сжатия monolith, фаза E).
- [x] Удалить experiments/* после переноса в `styles/glass`.
- [x] Документировать в README темы: NEW = glass default.

### Фаза E — Прод (только после gate)

- [ ] Ветка → review → Critic–Creator.
- [ ] Реальный iPhone, Reduce Transparency, Save Data.
- [ ] Опционально: NEW по умолчанию для новых пользователей (отдельное продуктовое решение).

## Порядок миграции без «большого взрыва»

```mermaid
flowchart LR
  A[styles.css monolith] --> B[split classic chunks]
  B --> C[glass tokens + chrome]
  C --> D[glass content by tab]
  D --> E[shrink classic]
  E --> F[NEW theme = default glass path]
```

На каждом шаге: **NEW включён** — виден прогресс; **Ember** — regression snapshot.

## Риски и митигация

| Риск | Митигация |
| --- | --- |
| Специфичность войны `!important` | Новая ветка через `[data-surface-ui="glass-ios"]` в отдельных файлах, постепенно **вырезать** старые правила, а не только накладывать |
| Perf iPhone | chrome-only blur; lite = solid; budget в QA |
| Desktop 2K/3440 | отдельный проход `content-week` + time-grid не трогать логику, только material |
| notes.css отдельно | единый `content-notes.css` импортируется после notes base |

## Критерии «CSS переработан»

1. Пресет **NEW** без overlay-hacks: стекло и material из `src/styles/glass/*`.
2. Нет `backdrop-filter` на `.timeline-card`, `.week-map`, `.note-card` в glass-ветке (проверка скриптом).
3. Classic темы визуально не регрессируют (до решения deprecate).
4. `pnpm run check`, glass QA + mobile perf + desktop layout.
5. Документация: этот план + обновлённый GLASS-IOS-EXPERIMENT → статус «реализовано в glass/*».

## Следующий шаг для исполнителя

Начать **Фазу A**: создать `src/styles/index.css` с параллельным импортом и перенести токены; затем **Фаза B** (chrome) — это даст максимальный визуальный сдвиг при выборе NEW.