# Adding a new theme

A theme is the look and wording of a game: title, story line, events, cards, colors and pictures. The board (its spaces and routes) is separate and can come from the board designer.

Run `node tests/engine.test.js` when you think you're done. It ends with a theme check (`tests/themes.test.js`) that names anything missing below, so nothing quietly falls back to another theme's words or the Beat Saber Games logo.

## Checklist

Copy the closest existing theme and change it. Chester themes have no `family` (GenX); Taco themes have `family: 'taco'` (Beaters).

1. **Theme entry** in `docs/js/content.js`, under `THEMES`:
   - `id` (same as its key), `name` (shown in the picker), `title`, `tagline` (the story line), `goal` (where Chester or Taco is headed)
   - `font` (its first font must be in the Google Fonts link in `docs/index.html`)
   - `palette.accent` (also the color bar on Discord posts)
   - `card` names (back, treasure, trick, task, fate) and `words` (card-space label, start, routes, escaped, results)
   - `routes.longer` and `routes.riskier` blurbs (`{n}` becomes the space count)
   - `kinds`: every event, with a title and an icon. Same list as the other themes in its family.
   - `stuck`: the Stuck! reaction drawing for its back-to-start spot: `grave`, `snowgrave`, `mud`, `snowdrift`, `sand`, `rabbithole`, `bus`, `letters` or `peonies`. A new kind of spot needs its own drawing in `STUCK` in `docs/js/fx.js`.
   - Optional: `look` (reuse another theme's look), `hat`, `hero`, `deck` (picture cards), `mapSet`, `art`, `artHero`, `artLayers` (pieces of the art that move, like branches and lanterns; the art needs plain background behind them), `shot`. Moving water, glows and a sky with fireworks and a day and night go in `ART_FX` in `docs/js/render.js`. `spaces` changes what a few spaces of the built-in board do for this theme only (never map, blocker or exit spaces); it applies to new games and sign-ups, not running games. `accBoard` is a function that returns a whole board of the theme's own (like LumberJack's for Snowy), used in AccSaber games only
2. **Card wording** in `WORDS` in `content.js` (20 cards), unless the theme has its own `deck`.
3. **Discord picture**: `thumb`, a square image in `docs/img/themes/`, at least 256x256 and made for Discord. The tests fail a new theme without one.
4. **Board look** in `docs/js/render.js`, `LOOKS.<look>` (sky, fence, decorations, tile colors). Skip if it reuses another look.
5. **Colors** in `docs/css/game.css`: a `body[data-theme="<look>"]` block (page colors and the title color). Skip if it reuses another look.
6. **Every theme**: a notification icon at `docs/img/push/<id>.png` (192x192, the theme's character).
7. **Map set** (Taco games): add it to `MAP_SETS` and set `mapSet`. Without one, the game plays the clan's default songs (`maps` in `worker/wrangler.toml`), not songs picked for the theme.
8. **New family only**: its finish words (escape, finish, made it...) as a set in `FINISH_WORDS` in `content.js`. Shared code never writes these words itself; the tests fail any that does.

## Things that follow on their own

- **Game name:** a game on a designer board uses the board's name (Host tools shows it everywhere, including Discord).
- **AccSaber mode** wording, rules, buttons and posts.
- **Finish words** (escape vs finish) come from the family's `FINISH_WORDS` set, everywhere: board, Host tools, How to play, Discord posts and pushes.
- **Picture cards** from a theme `deck` and board art from the designer board file.

## Before players see it

- Look at it in the demo (open `docs/index.html?demo=1` from your PC), Host tools theme picker, and How to play.
- Send a Discord test post from Host tools, Alerts, and check the picture and title.
- Bump `?v=` and `data-updated` as usual, then push.
