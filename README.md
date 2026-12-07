# Super Granny for Web

Experiment into the wonders of AI-generated software porting, from x86 assembly into React/TSX. Level editors are not implemented (yet).

Requires Node.js 22.12 or later, or a 20.x release from 20.19 on. Node 21 and older 20 and 22 releases are not supported).

    npm install
    npm run dev                                     # development server with hot reload

    npm run build                                   # type check, lint, then build the site into dist/
    npm run preview                                 # serve dist/

    npm run typecheck                               # only type checks (tsc)
    npm run lint                                    # only lints oxlint

### Deviations and bug fixes

I took some liberties with UI code in order for it to make sense in the context of the web platform. Quirks and bugs in **game logic code**, however, were retained in order to remain faithful to the original games, with a few exceptions that I deemed experience-ruining enough to intervene:

SG1:

- Dying costs 2 lives instead of 1
- Levels with light switches render a black rectangle in the top left of the screen while lights are turned on

SG2/2.5:

- Dying costs 2 lives instead of 1
- Using a teleporter that isn't wired up to a target crashes the game

SG3:

- Using a teleporter that isn't wired up to a target crashes the game
- Umbrella fails to open all the way and drops you back down if you walk rightward onto an air jet
- Buying the VIP pass from the shop after finishing the American FUNtier consumes a ride ticket instead of the VIP pass, and potentially puts you into ride ticket debt
- A monkey that's currently stealing a cat doesn't die as it should during any of these events:
  1. It falls into a hole Granny dug
  2. It's hit with the frying pan
  3. It's crushed by a falling crate
