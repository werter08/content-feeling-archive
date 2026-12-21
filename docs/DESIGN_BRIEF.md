# Design brief: Архив впечатлений (Archive of impressions)

## What it is
A personal archive of films, books, series and games. It doesn't only record *what* you finished, but *how it felt*: every entry has an overall score, about ten category scores (plot, characters, atmosphere, pace, emotions…), notes and quotes. Web app, used on phone and desktop, installable to the home screen.

**Who:** one person logging their own taste. Some open their archive to others.
**The feeling we want:** opening it should feel like looking at your own shelf, not like filling in a spreadsheet. Premium, personal, a little cinematic.

## How we work
1. **One screen, several feelings.** Design only the *Archive* screen below, in 4 clearly different directions. Same content, same functions, different mood, type, colour, density and card shape. Not four recolours of one layout.
2. The owner picks one (or mixes two).
3. Then all screens are designed in the chosen direction.
4. Then the code is rewritten to match.

## Step 1: the Archive screen (Books catalog)
Desktop 1440 wide and phone 390 wide for each direction.

Must contain:
- Brand «Архив впечатлений»; catalog tabs with counts: Фильмы, Книги, Сериалы, Игры
- Entry points: people, my year/insights, settings
- Switch «Архив / Для тебя» («Для тебя» = AI picks)
- Key figures: total in the archive, average score, best entry, entries per month this year with the yearly goal
- «Продолжить» row: what is being read now, with progress (page 120 of 400)
- Search, filters (status, type, genre) where an active filter has its own ✕, sorting, grid / by-series switch, multi-select, «Добавить книгу», more menu
- Cover grid. A card shows: cover, title, author and year, overall score, average of categories, status. Variants to show: finished, in progress, planned, dropped, not rated yet, a stacked series card («2 из 3»), and an entry without a cover image

## Step 2 (later): the other screens
Entry detail (cover, scores, outside ratings, series carousel, notes, quotes), editor with 1–10 scoring, «Для тебя», Год / Мой вкус / Списки / Цитаты, Люди and a person's public archive, settings, import, sign-in, empty / loading / offline / error states.

## Rules learned from the owner
- **No explanatory paragraphs.** Headers only; a small ⓘ where a hint is really needed.
- **Calm.** Say each thing once. "If I have to strain to understand it, it's dirty."
- Custom menus, never the browser's default dropdown.
- Everything attached to a cover moves with it on hover.
- Long Russian titles are normal: «Создание игры "The Last of Us"». They wrap, never cut mid-word.
- Interface in Russian by default, English available. Fonts must have full Cyrillic.

## Constraints
- Dark and light theme. Each catalog has its own accent colour (now: films coral, books lilac, series cyan, games orange); a direction may change them but the four must stay distinct.
- Cover art is varied and loud: the interface must not fight it.
- Text contrast at least 4.5:1, touch targets at least 44 px, visible keyboard focus, reduced-motion respected.
- Plain HTML, CSS and JavaScript, no framework and no build step. A strict Content-Security-Policy forbids inline styles. Prefer effects plain CSS can do.
- Scores can be shown out of 10 or out of 5.

## Where things are now
- Current look and tokens: `public/style.css` (variables at the top)
- Markup: `public/index.html`; screens are rendered in `public/js/app.js`, `me.js`, `people.js`, `lists.js`
- Fields and scores of every catalog: `public/js/catalogs.js`

The current design is a reference for *functions*, not for the look.
