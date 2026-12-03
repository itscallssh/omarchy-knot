// node tests/model.test.js
const assert = require("assert")
const M = require("./load.js")

let passed = 0
function test(name, fn) { fn(); passed++; console.log("ok - " + name) }

function checkBoard(b, n) {
  const seen = new Set()
  assert.ok(b.arrows.length >= 2, `level ${n}: at least two arrows`)
  for (const a of b.arrows) {
    assert.ok(a.cells.length >= 2, `level ${n}: arrow ${a.id} has a body`)
    assert.strictEqual(M.dirOf(a.cells), a.dir, `level ${n}: arrow ${a.id} points the way its last step goes`)
    for (let i = 0; i < a.cells.length; i++) {
      const [x, y] = a.cells[i]
      assert.ok(x >= 0 && y >= 0 && x < b.w && y < b.h, `level ${n}: inside the grid`)
      assert.ok(b.mask[y * b.w + x], `level ${n}: inside the board's shape`)
      const k = y * b.w + x
      assert.ok(!seen.has(k), `level ${n}: no two arrows share a cell`)
      seen.add(k)
      if (i > 0) {
        const [px, py] = a.cells[i - 1]
        assert.strictEqual(Math.abs(x - px) + Math.abs(y - py), 1, `level ${n}: arrow ${a.id} is one connected path`)
      }
    }
    const own = new Set(a.cells.map(([x, y]) => y * b.w + x))
    for (const [x, y] of M.lane(a, b.w, b.h)) assert.ok(!own.has(y * b.w + x), `level ${n}: arrow ${a.id} never runs into itself`)
  }
}

test("the first 200 levels are all sound and all solvable", () => {
  for (let n = 1; n <= 200; n++) {
    const b = M.makeLevel(n)
    checkBoard(b, n)
    assert.ok(M.solve(b).solvable, `level ${n} solvable`)
    assert.strictEqual(b.filled, b.cells, `level ${n}: every cell of the board is taken, no holes`)
    let count = 0
    for (const a of b.arrows) count += a.cells.length
    assert.strictEqual(count, b.cells, `level ${n}: filled matches the arrows`)
  }
})

test("far levels are sound too", () => {
  for (const n of [500, 777, 1000, 5000, 99999]) {
    const b = M.makeLevel(n)
    checkBoard(b, n)
    assert.ok(M.solve(b).solvable)
  }
})

test("a level number always makes the same board", () => {
  for (const n of [1, 17, 64, 250]) assert.deepStrictEqual(M.makeLevel(n), M.makeLevel(n))
})

test("levels get harder: each block of ten is harder than the one before, then hold at the top", () => {
  const avg = []
  for (let block = 0; block < 14; block++) {
    let sum = 0
    for (let n = block * 10 + 1; n <= block * 10 + 10; n++) sum += M.makeLevel(n).hardness
    avg.push(sum / 10)
  }
  for (let i = 1; i < 4; i++) assert.ok(avg[i] > avg[i - 1], `block ${i + 1} (${avg[i].toFixed(1)}) after block ${i} (${avg[i - 1].toFixed(1)})`)
  const top = Math.max(...avg.slice(0, 5))
  for (let i = 4; i < avg.length; i++) assert.ok(avg[i] > top * 0.85, `block ${i + 1} (${avg[i].toFixed(1)}) keeps near the top`)
})

test("the arrow count climbs clearly, level by level, until the board is full size", () => {
  let prev = 0, first = 0
  for (let n = 3; n <= 40; n++) {
    const k = M.makeLevel(n).arrows.length
    if (n === 3) first = k
    assert.ok(k >= prev * 0.9, `level ${n} has ${k} arrows after ${prev}`)
    prev = Math.max(prev, k)
  }
  assert.ok(prev >= first * 12, `level 40 should have many times the arrows of level 3 (${first} -> ${prev})`)
})

test("making a level a step at a time gives the same board, in small steps", () => {
  for (const n of [3, 42, 90]) {
    const mk = M.levelMaker(n)
    let steps = 0, worst = 0
    while (true) {
      const t = process.hrtime.bigint()
      const done = mk.step()
      worst = Math.max(worst, Number(process.hrtime.bigint() - t) / 1e6)
      if (done) break
      assert.ok(++steps < 100000, "it finishes")
    }
    assert.deepStrictEqual(mk.board, M.makeLevel(n))
    assert.ok(worst < 25, `level ${n}: no single step takes long (${worst.toFixed(1)} ms)`)
  }
})

test("the first level is a gentle start", () => {
  const b = M.makeLevel(1)
  assert.strictEqual(b.w, 4)
  assert.ok(b.firstFree >= 2)
  for (const a of b.arrows) assert.ok(a.cells.length <= 3, "short arrows only")
})

test("pulling every arrow in a solving order clears the board, and nothing else is needed", () => {
  for (const n of [1, 9, 33, 80]) {
    const g = M.newGame(n)
    let guard = 0
    while (g.left > 0 && guard++ < 1000) {
      const id = M.hint(g, -1)
      assert.ok(id >= 0, "a free arrow always exists")
      const r = M.pull(g, id)
      assert.ok(r.ok)
      if (g.left === 0) assert.ok(r.won)
    }
    assert.strictEqual(g.left, 0)
    assert.strictEqual(g.hearts, 3)
    assert.ok(g.grid.every(v => v === -1))
  }
})

test("a blocked pull costs a heart, moves nothing, and names what is in the way", () => {
  const b = { w: 4, h: 1, mask: [true, true, true, true], arrows: [
    { id: 0, cells: [[0, 0], [1, 0]], dir: 1 },
    { id: 1, cells: [[3, 0], [2, 0]], dir: 3 }
  ] }
  const g = { board: b, grid: M.occupancy(b), alive: [true, true], left: 2, hearts: 3, mistakes: 0, moves: 0 }
  const r = M.pull(g, 0)
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.blocker, 1)
  assert.strictEqual(r.travel, 0)
  assert.strictEqual(g.hearts, 2)
  assert.deepStrictEqual(g.alive, [true, true])
  // Facing each other, neither can ever leave: the solver says so.
  assert.strictEqual(M.solve(b).solvable, false)
})

test("the last heart ends the round and further pulls are ignored", () => {
  const b = { w: 3, h: 1, mask: [true, true, true], arrows: [
    { id: 0, cells: [[0, 0], [1, 0]], dir: 1 }, { id: 1, cells: [[2, 0]], dir: 3 }
  ] }
  b.arrows[1].cells = [[2, 0]]
  const g = { board: b, grid: M.occupancy(b), alive: [true, true], left: 2, hearts: 1, mistakes: 0, moves: 0 }
  assert.strictEqual(M.pull(g, 0).lost, true)
  assert.strictEqual(M.pull(g, 0).ignored, true)
  assert.strictEqual(M.pull(g, 99).ignored, true)
})

test("a removed arrow can't be pulled twice and frees its cells", () => {
  const g = M.newGame(5)
  const id = M.hint(g, -1)
  assert.ok(M.pull(g, id).ok)
  assert.strictEqual(M.pull(g, id).ignored, true)
  for (const [x, y] of g.board.arrows[id].cells) assert.strictEqual(M.arrowAt(g, x, y), -1)
})

test("keyboard steps move to an arrow in the pressed direction", () => {
  const b = { w: 5, h: 5, mask: Array(25).fill(true), arrows: [
    { id: 0, cells: [[2, 3], [2, 2]], dir: 0 },
    { id: 1, cells: [[4, 1], [4, 2]], dir: 2 },
    { id: 2, cells: [[0, 1], [0, 2]], dir: 2 },
    { id: 3, cells: [[1, 4], [2, 4]], dir: 1 }
  ] }
  const g = { board: b, grid: M.occupancy(b), alive: [true, true, true, true], left: 4, hearts: 3 }
  assert.strictEqual(M.step(g, 0, 1, 0), 1)
  assert.strictEqual(M.step(g, 0, -1, 0), 2)
  assert.strictEqual(M.step(g, 0, 0, 1), 3)
  assert.strictEqual(M.step(g, 3, 0, 1), 3, "nothing below the bottom row: stay")
  g.alive[1] = false
  assert.notStrictEqual(M.step(g, 0, 1, 0), 1, "never a removed arrow")
})

test("the escape draws the arrow out and away", () => {
  const [t0, h0] = M.escapeSpan(4, 10, 0)
  assert.deepStrictEqual([t0, h0], [0, 3])
  const [tm, hm] = M.escapeSpan(4, 10, 0.3)
  assert.ok(hm - tm > 3, "stretched mid-pull")
  const [t1, h1] = M.escapeSpan(4, 10, 1)
  assert.deepStrictEqual([t1, h1], [10, 13])
  for (let t = 0; t <= 1; t += 0.05) {
    const [a, b] = M.escapeSpan(4, 10, t)
    assert.ok(b - a >= 3 - 1e-9, "never shorter than itself")
  }
  assert.strictEqual(M.bumpOffset(2, 0), 0)
  assert.ok(Math.abs(M.bumpOffset(2, 0.4) - 2.32) < 1e-9)
  assert.ok(Math.abs(M.bumpOffset(2, 1)) < 1e-9)
})

test("an escaping arrow leaves the board completely", () => {
  const g = M.newGame(40)
  for (const a of g.board.arrows) {
    const pts = M.track(a, g.board.w, g.board.h)
    const dist = M.lane(a, g.board.w, g.board.h).length + a.cells.length + 1
    const [tail] = M.escapeSpan(a.cells.length, dist, 1)
    const p = M.pointAt(pts, tail)
    assert.ok(p[0] < -0.5 || p[1] < -0.5 || p[0] > g.board.w - 0.5 || p[1] > g.board.h - 0.5, "tail is off the board")
    assert.ok(tail + a.cells.length - 1 <= pts.length - 1, "the track is long enough")
  }
})

test("span follows the corners of the path", () => {
  const pts = [[0, 0], [1, 0], [1, 1], [1, 2]]
  assert.deepStrictEqual(M.span(pts, 0.5, 2.5), [[0.5, 0], [1, 0], [1, 1], [1, 1.5]])
})

test("saved progress is read defensively", () => {
  assert.deepStrictEqual(M.parseProgress(""), { level: 1, unlocked: 1, cleared: 0, perfect: 0 })
  assert.deepStrictEqual(M.parseProgress("[]"), { level: 1, unlocked: 1, cleared: 0, perfect: 0 })
  assert.deepStrictEqual(M.parseProgress('{"level":9,"unlocked":4}').level, 4)
  assert.strictEqual(M.parseProgress('{"unlocked":"<b>x</b>"}').unlocked, 1)
  assert.strictEqual(M.parseProgress('{"unlocked":1e99}').unlocked, 100000)
  const p = { level: 3, unlocked: 7, cleared: 6, perfect: 2 }
  assert.deepStrictEqual(M.parseProgress(M.serialiseProgress(p)), p)
})


test("the keyboard cursor moves one cell, skips emptied cells, and never leaves the board", () => {
  const g = M.newGame(M.makeLevel(12), 3)
  const w = g.board.w, h = g.board.h
  let c = M.startCursor(g)
  assert.ok(M.arrowAt(g, c[0], c[1]) >= 0)
  const right = M.cursorMove(g, [0, 0], 1, 0)
  assert.deepStrictEqual(right, [1, 0])
  for (let i = 0; i < 4 * w; i++) {
    c = M.cursorMove(g, c, [1, -1, 0, 0][i % 4], [0, 0, 1, -1][i % 4])
    assert.ok(c[0] >= 0 && c[1] >= 0 && c[0] < w && c[1] < h && M.arrowAt(g, c[0], c[1]) >= 0)
  }
  // Empty a whole column: the cursor jumps over it.
  for (let y = 0; y < h; y++) { const id = M.arrowAt(g, 1, y); if (id >= 0) { g.alive[id] = false; for (const [x, yy] of g.board.arrows[id].cells) g.grid[yy * w + x] = -1 } }
  const over = M.cursorMove(g, [0, 0], 1, 0)
  assert.ok(over === null || over[0] >= 2 || M.arrowAt(g, over[0], over[1]) >= 0)
})

console.log(passed + " passed")
