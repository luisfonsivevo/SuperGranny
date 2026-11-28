# Super Granny 3 for Web

Experiment into the wonders of AI-generated software porting, from x86 assembly into React/TSX. Level editor is not implemented (yet).

Requires Node.js 22.18+ / 23.6+ (runs `build.ts` directly, with its built-in TypeScript type stripping).

    npm install
    npm run build                                   # type check, lint, then build sg3.html
    GRANNY_DATA=/path/to/GrannyData00.data npm run build

`npm run typecheck` only type checks; `npm run lint` only lints (oxlint, rules in `.oxlintrc.json`). The output is one self-contained file, `sg3.html`; open it in a browser
(from a `file:///` URL or `localhost` the developer helpers listed in the console are available).
