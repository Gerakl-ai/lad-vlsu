# Эксперимент: Liquid Glass / iOS-премиум (отдельно от прода)

Статус: **реализовано в `src/styles/glass/*`**, не в релизном пути по умолчанию (пресет **NEW** / `?glass=1`).

## Зачем

Проверить, может ли ЛАД выглядеть как нативный iOS/Telegram: стеклянная **хром-слой** (навигация, таб-бар, шторки), читаемый **контент-слой** (пары, неделя, записи), без просадки на слабых телефонах.

## Референсы (что именно копируем по смыслу)

| Источник | Берём | Не берём |
| --- | --- | --- |
| [Apple HIG — Materials / Liquid Glass](https://developer.apple.com/design/human-interface-guidelines/materials) | Стекло только у **контролов и навигации**; regular blur для текста; clear вариант над «живым» фоном + при необходимости затемнение ~35%; **scroll edge** под плавающим UI | Стекло на всём подряд, glass-on-glass, тонировать каждую кнопку |
| WWDC25 «Meet Liquid Glass» | Отдельный **functional layer** над контентом; контент может «подглядывать»; спокойные steady states | Пересечение контента и стекла без отступа; кислотные tint на всех элементах |
| Telegram iOS (визуально) | Плавающий **капсульный таб-бар**, мягкие группы, тонкие разделители, ощущение «системной» глубины | Полное копирование чатовых пузырей в расписании |
| [Пульт](https://pult-app.github.io/) (концепт) | **Повторное нажатие** активной вкладки: скролл контента вверх + короткий отклик pill/иконки | Логика авторизации и чужая вёрстка dock |

## Архитектура в ЛАД

```
┌─ functional layer (glass-ios) ─────────────────┐
│  topbar · bottom-nav · sheets · command palette   │
├─ content layer (material fills, не стекло) ───────┤
│  hero · timeline · week · notes · settings       │
├─ background layer ────────────────────────────────┤
│  ambient-grid · light-sweep (приглушён под читаемость) │
└──────────────────────────────────────────────────┘
```

Принцип: classic остаётся в `src/styles.css`; glass подключается из `src/styles/glass/*` (после `theme.css`) по флагу `data-surface-ui="glass-ios"` на `<html>` (пресет **NEW**, `?glass=1` или `lad.experiment.glass`). Логика флага: `src/surface/glassSurface.ts`.

## Как включить (не прод по умолчанию)

1. Ветка: `experiment/glass-ios` (работа только там).
2. Локально: в **Темах** выбрать пресет **NEW**, или `pnpm run dev` + `?glass=1`, или `localStorage.setItem('lad.experiment.glass','1')`.
3. Доп. референс skill: [ios27-ui-skill](https://github.com/imtiyazakiwat/ios27-ui-skill) (правила «стекло только на хроме»).
3. Прод не меняется, пока флаг не включён явно (на проде не подсовываем в темы).

Отключение: `?glass=0` или `localStorage.removeItem('lad.experiment.glass')`.

## Типографика (HIG / SF)

При `data-surface-ui="glass-ios"` подключается шкала из `src/styles/tokens/typography.css` и правила в `src/styles/glass/typography.css`:

- стек **SF Pro** через `system-ui`, `-apple-system` (без Inter в glass-ветке);
- веса **400–700** вместо «900» монолита;
- роли: Large Title, Title 1–3, Headline, Body, Footnote, Caption;
- **Inset Grouped** списки: `grouped-lists.css`, зоны касания ≥44px: `hig-touch.css`.

Переключатель **«Новый дизайн»** (`lad.surface.design`) и `?glass=1` включают `glass-ios` независимо от палитры. Старый пресет темы `new` мигрирует в Midnight + включённый дизайн.

## Дизайн-токены (целевой набор)

| Токен | Назначение |
| --- | --- |
| `--lg-blur-chrome` / `--glass-blur-chrome` | 24–30px хром, `saturate(1.48–1.62)` |
| `--glass-fill` | specular + frost gradient + `color-mix` tint |
| `--lg-specular-top`, `--lg-frost-veil` | верхний блик и матовый слой |
| `--glass-stroke` | 0.5px rim на капсуле/доке |
| `--lg-shadow-float` | внешняя тень плавания |
| `--lg-radius-dock` / `--lg-radius-capsule` | 30px dock, 24px top capsule |
| `--lg-radius-group` / `-inset` | 14px / 12px Inset Grouped |
| `--glass-content-fill` | material без `backdrop-filter` |
| `--glass-scroll-edge` | градиент+blur у верхнего/нижнего края скролла |

Локально на телефоне в LAN: `pnpm run dev:phone` или `pnpm run dev:glass:phone` (`--host 0.0.0.0`), затем `http://<IP>:5173/?glass=1` + тема **ember** для проверки светлого стекла.

Vibrancy: текст на стекле — `--theme-nav-text`, вторичный — приглушённый, без серого «мыла».

## Волна glass-ios (09.12.2026)

Дозакрыты «дыры» между монолитом и glass-ios:

- `freshness-banner`, `subgroup-picker`: material в `classic-neutralize.css`, типографика в `typography.css`.
- Записи: inset grouped строки в `content-notes.css` (без blur на карточках).
- Неделя: ритм/нагрузка (`week-rhythm`) в `content-week.css`.
- Сравнение групп: `content-comparison.css` (glass sheet + material controls).
- Таб-бар: подписи и pill-selection в `ios-shell.css`; grabber/отступы шторок в `sheets.css`.
- Скрипт `scripts/capture-glass-baselines.cjs` для снимков в `artifacts/design/glass-ios/`.

### Layout (09.12.2026, итерация 2)

- **Горизонтальный overflow в `content-scroll`:** у inset-элементов (`freshness-banner`, прямые `section`) `margin-inline: 2px` суммировался с шириной 100% и давал `scrollWidth > clientWidth` (типично +4px; воспроизводился на 768×1024 и узких телефонах). Правка в `grouped-lists.css`: `max-width: calc(100% - 4px)` для полей с боковым inset; для остальных прямых детей `content-scroll` — `max-width: 100%`. В `qa-desktop-layout.cjs` проверка `horizontalOverflow` снова включена при `QA_GLASS=1`.
- **Неделя на desktop 2560:** как в монолите — **3 колонки** `week-list` до 3440px; **time-grid** (`desktop-week-calendar`, 6 дней) только **≥3440px**. Метрика `weekColumns` в `qa-desktop-surfaces.cjs` считает скрытый calendar как неактивный.

Проверка волны: `vite build`, preview на `4173`, `src/features/themes/theme.test.ts`, `node --check public/sw.js`, `node scripts/qa-glass-surface.cjs`, `node scripts/qa-mobile-glass-perf.cjs`. Chromium для Playwright: пустой `PLAYWRIGHT_CHROMIUM_PATH` даёт bundled (`scripts/qa-chromium-launch.cjs`), иначе Edge по умолчанию.

**Desktop evidence (glass):** после build + preview `QA_GLASS=1 node scripts/qa-desktop-surfaces.cjs` и `QA_GLASS=1 node scripts/qa-desktop-layout.cjs`. Скрипты добавляют `glass=1` в URL; для плавающего tab-bar ожидания dock-gap вместо «nav вплотную к низу viewport». Классические проверки непрозрачного comparison-sheet (`surfaceAlpha ≥ 0.999`) при `QA_GLASS=1` заменены на blur chrome.

**Ручная QA (re-tap таб-бара):** `?glass=1`, прокрутить «Сегодня» вниз, снова нажать «Сегодня» — контент плавно в начало, pill и иконка коротко «отзываются»; на десктопе (sidebar) то же без pill, только скролл.

## Итерация 3 layout + declutter (09.12.2026)

**Layout (glass-ios):**

- Планшет **768×1024:** без горизонтального overflow; плавающий dock с отступом от низа.
- Desktop sidebar: колонка **210px** (убраны боковые margin у стеклянного rail, иначе QA видел 190px).
- Свернутый sidebar: иконки по центру pill, без классического `::after` слева.
- **2560×1440:** сетка недели 3 колонки, **6** day-карточек (time-grid только с 3440px).

**Declutter (`src/styles/glass/declutter.css`, только при `data-surface-ui="glass-ios"`):**

| Зона | Решение |
| --- | --- |
| Topbar | Скрыта `sync-line` (институт/статус уже в brand и week-chip). |
| Неделя | Убран eyebrow «Расписание» над «Неделя». |
| Телефон | В week-chip без иконки refresh; скрыт desktop command trigger; иконка в summary карты нагрузки. |
| Настройки | Убран декоративный `settings-hero::after`. |
| Марка группы | Material вместо градиентного badge. |
| Записи | Заголовок списка без ALL CAPS. |
| Карточки недели | Слабее тени, без hover-scale на rhythm-day. |

Классика без флага glass **не затронута**. QA glass: `QA_GLASS=1` в `qa-desktop-layout.cjs` / `qa-desktop-surfaces.cjs` не требует classic tab-slide анимаций.

## Фазы (измеримые)

### Фаза 0 — каркас

- [x] Документ и флаг эксперимента
- [x] Токены (`glass-tokens.css`, идеи [liquid-glass-components](https://github.com/jcm-developer/liquid-glass-components))
- [x] `scripts/qa-glass-surface.cjs`
- [x] Базовые скриншоты `artifacts/design/glass-ios/`: 390×844 «Сегодня», 430×932 «Неделя», 390×844 «Записи», 1280×800 «Настройки», 1280×800 шторка тем (ember), 1440×900 сравнение групп, 1280×800 command palette (`node scripts/capture-glass-baselines.cjs` при `vite preview`)
- [ ] Доп. кадры 402×874 / 2560 и group picker при регрессе

### Фаза 1 — хром

- [x] Sheets + grabber, command palette, date navigator (material chips)
- [x] Desktop sidebar glass
- [x] Scroll edge у topbar/bottom-nav (mobile)

### Фаза 2 — контент (material, не glass)

- [x] Карточки без `backdrop-filter`, grouped radius + separators
- [x] Hero sigil clear glass
- [x] Notes list / note-card

### Фаза 3 — темы и доступность

- [x] Настройки tint для `obsidian` / `porcelain` семейств
- [x] `prefers-reduced-transparency`, `prefers-contrast: more`, `lite`

### Фаза 4 — gate (лаборатория, merge отдельно)

Критерии слияния в main: QA mobile perf не хуже базы; контраст WCAG на стекле; 4 вкладки + picker + офлайн; критик без blockers.

## Риски

| Риск | Митigation |
| --- | --- |
| Перегрев / jank на iPhone | Стекло только хром; blur off в lite; тот же budget, что mobile perf |
| Нечитаемость на светлой теме | regular glass + толще material под текст |
| Расползание scope | Один файл overlay + флаг; не трогать data/SW |
| «Дешёвый glassmorphism 2018» | Следовать HIG: без glass-on-glass, без blur на карточках списка |

## Gate перед любым merge

`pnpm run check`, `scripts/qa-mobile-perf.cjs`, `scripts/qa-desktop-layout.cjs`, замеры viewport, сравнение скриншотов с/без флага, реальный iPhone по возможности.

## Связь с roadmap

Приоритет 3–4 из `CONTINUOUS-IMPROVEMENT.md`: удобство телефона/ПК и плавность без лишней нагрузки. Эксперимент не подменяет достоверность расписания (приоритет 1).