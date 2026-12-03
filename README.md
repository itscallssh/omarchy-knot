# Knot

![Knot](banner.png)

**An arrow puzzle in your Omarchy bar.** Every arrow wants out, but an arrow can only leave when nothing stands between its head and the edge of the board. Pull them in the right order and the knot comes undone.

![Knot's panel](preview.png)

## How to play

- Pull an arrow and it slides out along its own path, head first, like a cord drawn out of a knot.
- It only gets out if every cell in front of its head is empty. If something is in the way, it bumps into it, both of them flash, and you lose a heart.
- You have three hearts per board. Clear every arrow to untie the level.
- Removing an arrow only ever frees space, so you can never get stuck. Every board can be cleared, and Knot proves it before showing you one.

## Levels

Levels never run out, and every level is bigger than the last. Every board is packed full, with no empty cells: the arrows wind round each other and nest inside one another's turns. The first two levels teach the rule with about 6 arrows; after that each level adds about four more, so level 10 has about 40, level 20 about 75 and level 40 about 175. Past 40 the climb slows to a couple a level, up to about 215 arrows on a 32×32 board by level 60. All the way up, the chain of arrows waiting on each other gets longer: once the best board is picked, Knot turns arrows round one by one and keeps each turn only if the board is still solvable and harder. Every level ending in 5 from 15 on is a breather, a little easier than its neighbours, so the climb has a rhythm instead of a wall. From level 9 the boards take shapes: rounds, diamonds, octagons, crosses and hearts. Every tenth level is a **tight knot**: a bigger, denser board that takes longer to undo.

A level is made in two passes. Arrows are laid down in reverse, each with a clear way out past the ones already there, hugging the edges and the arrows beside them. Then every cell left over is filled in by growing an arrow's tail or head, splitting an arrow, or adding a short one, and each change is kept only if the board can still be cleared.

Each level is made from its number, so level 37 is the same board for everyone. Boards are made in small slices between frames, one level ahead, so the next one is ready when you are and the shell never stutters.

## Keys

| Key | What it does |
| --- | --- |
| Arrow keys or `h` `j` `k` `l` | Move the cursor one cell; the arrow under it lights up. Hold a key to glide |
| `Enter` or `Space` | Pull it |
| `?` or `f` | Show an arrow that can get out now |
| `r` | Start the board again |
| `[` and `]` (or `p` and `n`) | Go back to an earlier level, or forward to one you've reached |
| `Esc` | Close |

The cursor is a small dot that glides from cell to cell and skips cells that are already empty. After a pull it stays where it is, or steps to the nearest arrow, so you can keep going without hunting. The hint puts the cursor on the arrow's head.

The mouse works too: point at an arrow and click it. Once you use the keys the mouse highlight goes away until the mouse really moves, and the cursor picks up from the cell under the mouse.

To open Knot from a key binding, call `omarchy-shell io.github.itscallssh.knot toggle`.

## Install

```bash
omarchy plugin add https://github.com/itscallssh/omarchy-knot.git --enable
```

Then put it on the bar from the bar settings, or with `omarchy bar put io.github.itscallssh.knot --section right`.

### Updating

```bash
omarchy plugin update io.github.itscallssh.knot --yes && omarchy restart shell
```

It updates without showing the changes or asking first, then restarts the shell so the new version loads. Your level and progress are kept.

## Dependencies

None beyond Omarchy 4.5 or newer. Knot is plain QML and JavaScript inside omarchy-shell: no packages, no services, no network.

## Remove

```bash
omarchy plugin remove io.github.itscallssh.knot
rm -rf ~/.local/state/omarchy-knot
```

The second line deletes your saved progress; skip it to keep your level for later.

Your progress (your level, the highest level you've reached, and how many boards you've cleared) is saved in `~/.local/state/omarchy-knot/progress.json`.

## It fits your desktop

Knot draws in your theme's colours and follows it when you switch. It follows Omarchy's language setting (English and Persian so far), and it respects the setting that turns animations off.

## Development

```bash
tests/run.sh                         # the rules and the level maker, under node
OMARCHY_PATH=~/.local/share/omarchy tools/look.sh out.png [theme] [language]
```

`tools/look.sh` renders the panel in a headless compositor and plays a scripted plan against it (`LOOK_PLAN="level:40 open pull blocked win"`). `Model.mjs` holds the rules, the level maker and the motion curves. It's plain JavaScript, shared by the panel, the worker that makes levels, and the tests.

## License

MIT
