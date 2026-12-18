# Retro Basketball

An original arcade basketball game inspired by the quick offense and franchise progression of classic sports games. No libraries, downloads, accounts, or external assets required.

## Play

Run `node server.mjs` from this folder, then open [http://127.0.0.1:4180](http://127.0.0.1:4180). Requires Node.js 18 or newer. Set `PORT` to use another port.

## Controls

- **WASD / arrow keys:** move the ballhandler. You can also tap the court to move.
- **Hold Space, then release:** shoot. Release inside the green zone for the best chance.
- **X:** pass to your next teammate.
- **P / Escape:** pause or resume.
- **Touch:** use the directional pad, Pass, and Hold to Shoot buttons.

Attack the basket on the right. Your defense plays automatically between possessions. Each game has four 45-second quarters; a tie goes to sudden-death overtime. Practice mode has no game-clock pressure.

Every shot is probabilistic, including green releases and dunks. Your odds depend on distance, defensive pressure, shooting rating, release timing, and difficulty. Watch the live make percentage below the meter; pass to get open or drive for a higher-percentage finish. A good release maximizes your odds, and even a good look can miss.

Win a five-game season with the Oakland Oaks. Wins earn two training credits and losses earn one. Spend two credits to improve a player's shooting, speed, or defense. Completed results and roster upgrades save locally in your browser. Games in progress do not survive a reload. Blocking browser storage still permits play, but progress lasts only for the session.

Use **My roster** to train players and **The league** for standings and the schedule. Audio is off initially; enable it with the speaker button.

## Development

- `index.html`, `styles.css`: responsive app interface.
- `app.js`: game, roster, and season screens.
- `game.js`: canvas graphics, simulation, input, and synthesized audio.
- `shooting.js`: shared shot probability model for gameplay and meter feedback.
- `season.js`: validated local persistence and league simulation.
- `server.mjs`: local static server bound to loopback.

Run shooting balance and season checks with `node --test *.test.js`.
