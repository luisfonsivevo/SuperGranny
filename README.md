# Super Granny 3 for Web

Experiment into the wonders of AI-generated software porting, from x86 assembly into React/TSX. Level editor is not implemented (yet).

Requires Node.js 20.19+ / 22.12+ (Vite 8).

    npm install
    npm run dev                                     # development server with hot reload
    npm run build                                   # type check, lint, then build the site into dist/
    npm run preview                                 # serve dist/

`npm run typecheck` only type checks; `npm run lint` only lints (oxlint, rules in `.oxlintrc.json`).

`assets/` is served as it is: the game's data (`GrannyData00.data`, fetched at start-up), the icon, and the loading
screen's files (`assets/loadscreen`, extracted from the data, since the loading screen shows before the data arrives).
Its font is made in advance from the data by `npm run loadscreen-font` (`scripts/loadscreen-font.ts`).

`npm run unpack-data -- OUT_DIR` unpacks the game's data into a folder, its XML files unscrambled, to read and search it.
`scripts/` also has the tools used to port the game from its original executable (see `scripts/README.md`).
The site needs a web server (it fetches the data); on `localhost` the developer helpers listed in the console are
available.
