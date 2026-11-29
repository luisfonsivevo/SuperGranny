# Super Granny 1 and 3 for Web

Experiment into the wonders of AI-generated software porting, from x86 assembly into React/TSX: Super Granny 3
(`prog.exe`) and Super Granny 1 (`granny.exe`). SG3's level editor is not implemented (yet); SG1 never had one.

SG1 is ported as the full version: the WildTangent demo, unlock and buy screens never show, and with no leaderboard its
Contest Mode is not offered. It keeps the level previews it makes the first time a level is played in the browser's
storage.

Requires Node.js 22.12 or later, or a 20.x release from 20.19 on (Vite 8 asks for `^20.19.0 || >=22.12.0`: Node 21 and
older 20 and 22 releases are not supported).

    npm install
    npm run dev                                     # development server with hot reload
    npm run build                                   # type check, lint, then build the site into dist/
    npm run preview                                 # serve dist/

`npm run typecheck` only type checks; `npm run lint` only lints (oxlint, rules in `.oxlintrc.json`).

The site's front page (`index.html`) links to each game. A game is a page of its own, `<game>/index.html` (`sg1`, `sg2`,
`sg2.5`, `sg3`), with its source in `<game>/src/` and its files in `<game>/assets/`, served beside the page as they are: the game's data
(`GrannyData00.data`, fetched at start-up), the icon, the help pages, and the loading screen's files (`loadscreen/`,
extracted from the data, since the loading screen shows before the data arrives). SG3's loading screen font is made in
advance from the data by `npm run loadscreen-font` (`scripts/loadscreen-font.ts`).

`npm run unpack-data -- GAME OUT_DIR` unpacks a game's data into a folder, its XML files unscrambled, to read and search
it. `scripts/` also has the tools used to port the games from their original executables (see `scripts/README.md`).
The site needs a web server (it fetches the data); on `localhost` the developer helpers listed in the console are
available.

`npm run make-preview -- sg2|sg2.5` makes the first level's picture the level selector shows a new player
(`<game>/assets/previews/1.png`) with the game's own preview routine, running the game in headless Chrome.

Super Granny Winter Wonderland (`sg2.5`) is SG2's code with its own data: `sg2.5/index.html` runs `sg2/src` with
`data-game="sg2_5"`, and every place its exe differs from SG2's is in `sg2/src/ww.ts`.
