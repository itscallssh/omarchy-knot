// Knot's rules and level maker. Pure JavaScript with no QML types, so the
// whole game can be tested with node (tests/model.test.js).
//
// A board is a w x h grid. An arrow is a path of cells, tail first and head
// last; it points the way its last step goes. Pulling an arrow sends it out
// along that line: it leaves only if every cell from its head to the edge of
// the grid is empty. Removing an arrow only ever frees cells, so a board can
// never lock up: anything free now stays free, and a board is solvable
// exactly when pulling free arrows one after another empties it.
//
// Levels are made backwards. Each new arrow is placed so its own lane is
// clear of the arrows already there; it may lie across their lanes, which is
// what ties the knot. Pulling them in the reverse order of placement always
// works, so every level can be cleared, and solve() proves it again before a
// level is handed out.

var DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]] // up, right, down, left

// A small, fast seeded generator (mulberry32), so a level number always
// makes the same board.
function rng(seed) {
  var a = seed >>> 0
  return function() {
    a = (a + 0x6D2B79F5) >>> 0
    var t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function clampInt(v, lo, hi) {
  v = Math.floor(Number(v))
  if (!isFinite(v)) v = lo
  return Math.max(lo, Math.min(hi, v))
}

// The shapes a board can take. u and v run from -1 to 1 across the grid.
var SHAPES = {
  square: function(u, v) { return true },
  round: function(u, v) { return u * u + v * v <= 1.08 },
  octagon: function(u, v) { return Math.abs(u) + Math.abs(v) <= 1.55 },
  diamond: function(u, v) { return Math.abs(u) + Math.abs(v) <= 1.32 },
  cross: function(u, v) { return (Math.abs(u) < 0.42 || Math.abs(v) < 0.42) || (Math.abs(u) + Math.abs(v) < 1.0) },
  heart: function(u, v) {
    var x = u * 1.18, y = -v * 1.25 + 0.28
    var a = x * x + y * y - 1
    return a * a * a - x * x * y * y * y <= 0
  }
}

// How a level number turns into a board. Everything grows slowly and keeps
// growing: the grid, how long and how winding the arrows are, how full the
// board is, and how deeply the arrows hold each other in.
var MAX_SIZE = 32

function difficulty(level) {
  var n = clampInt(level, 1, 100000)
  var boss = n >= 10 && n % 10 === 0
  // The first two levels teach the rule on a small board; then it climbs.
  var shape = "square"
  if (n >= 9) {
    var cycle = ["square", "round", "diamond", "square", "octagon", "heart", "square", "cross"]
    var bosses = ["round", "heart", "octagon", "diamond"]
    shape = boss ? bosses[(n / 10) % bosses.length] : cycle[Math.floor(n / 3) % cycle.length]
  }
  // Every level has clearly more arrows than the one before: the count the
  // level aims for climbs by about four a level, and the grid is sized to fit
  // that many, so the board grows nearly every level.
  var climb = function(k) { return 6 + 4 * (k - 2) + k * k / 60 }
  // Past level 40 the climb slows to a couple of arrows a level, so the
  // boards keep growing without the cells getting too small to read.
  var arrows = n <= 2 ? 5 + n : Math.round((boss ? 1.15 : 1) * (n <= 40 ? climb(n) : climb(40) + 1.6 * (n - 40)))
  var maxLen = n <= 2 ? 2 : Math.min(6, 3 + Math.floor(n / 12))
  var avgLen = n <= 2 ? 2.4 : 2.7 + Math.min(1.3, n / 30)
  var AREA = { square: 1, round: 0.83, diamond: 0.79, octagon: 0.9, heart: 0.63, cross: 0.65 }
  // Once the grid is as big as it gets, a shape that wastes corners would
  // mean fewer arrows than the level before, so the board stays square.
  if (n > 40) shape = n % 2 ? "square" : "octagon"
  if (Math.sqrt(arrows * avgLen / AREA[shape]) > MAX_SIZE) shape = "square"
  var area = AREA[shape]
  var size = n <= 2 ? 4 : Math.min(MAX_SIZE, Math.max(5, Math.round(Math.sqrt(arrows * avgLen / area))))
  // The hardness this level aims for. It climbs every level, and keeps
  // climbing once the grid is full size, through longer chains of arrows
  // waiting on each other and fewer free at the start. Every fifth level from
  // 15 is a breather, a little easier than its neighbours, so the climb has
  // a rhythm instead of a wall.
  var target = n <= 40 ? 13 * n : Math.min(1200, 520 + 7 * (n - 40))
  if (boss) target *= 1.15
  else if (n >= 15 && n % 10 === 5) target *= 0.8
  return {
    level: n,
    size: size,
    arrows: arrows,
    shape: shape,
    boss: boss,
    minLen: n < 4 ? 2 : (n < 20 ? 2 : 3),
    maxLen: boss ? Math.min(14, maxLen + 2) : maxLen,
    turn: Math.min(0.55, 0.06 + n * 0.012),
    hug: Math.min(0.9, 0.45 + n * 0.012),
    // The board is placed this full, and then every cell left over is
    // filled in, so the finished board has no holes.
    fill: 0.97,
    greed: n <= 40 ? Math.min(1, (boss ? 0.5 : 0.25) + n / 25) : Math.min(2.2, 1 + (n - 40) / 50),
    depth: Math.min(size + 4, 2 + Math.floor(n / 4)),
    tries: Math.min(n > 40 ? 18 : 14, (boss ? 10 : 6) + Math.floor(n / 20)),
    target: target,
    // How many arrows may be turned round to tighten the chosen board.
    polish: n < 6 ? 0 : Math.min(2000, n * 15)
  }
}

function makeMask(w, h, shape) {
  var test = SHAPES[shape] || SHAPES.square
  var mask = []
  for (var y = 0; y < h; y++)
    for (var x = 0; x < w; x++) {
      var u = w > 1 ? (2 * x + 1) / w - 1 : 0
      var v = h > 1 ? (2 * y + 1) / h - 1 : 0
      mask.push(!!test(u, v))
    }
  return mask
}

// The cells in front of an arrow's head, out to the edge of the grid.
function lane(arrow, w, h) {
  var head = arrow.cells[arrow.cells.length - 1]
  var d = DIRS[arrow.dir]
  var out = []
  var x = head[0] + d[0], y = head[1] + d[1]
  while (x >= 0 && y >= 0 && x < w && y < h) {
    out.push([x, y])
    x += d[0]; y += d[1]
  }
  return out
}

function dirOf(cells) {
  var a = cells[cells.length - 2], b = cells[cells.length - 1]
  var dx = b[0] - a[0], dy = b[1] - a[1]
  for (var i = 0; i < 4; i++) if (DIRS[i][0] === dx && DIRS[i][1] === dy) return i
  return -1
}

// One attempt at a candidate arrow with its head on (hx, hy).
var scratch = { lane: new Int32Array(0), used: new Int32Array(0), stamp: 0 }

function growArrow(grid, mask, w, h, hx, hy, dir, len, turn, random, hug) {
  var d = DIRS[dir]
  // Its own lane must be empty, now and for its body. Lane and body cells
  // are marked with this call's stamp in shared scratch arrays, so trying a
  // shape allocates next to nothing.
  var x = hx + d[0], y = hy + d[1]
  while (x >= 0 && y >= 0 && x < w && y < h) {
    if (grid[y * w + x] >= 0) return null
    x += d[0]; y += d[1]
  }
  if (scratch.lane.length < w * h) { scratch.lane = new Int32Array(w * h); scratch.used = new Int32Array(w * h); scratch.stamp = 0 }
  var stamp = ++scratch.stamp
  var laneMark = scratch.lane, usedMark = scratch.used
  x = hx + d[0]; y = hy + d[1]
  while (x >= 0 && y >= 0 && x < w && y < h) { laneMark[y * w + x] = stamp; x += d[0]; y += d[1] }
  var body = [[hx, hy]]
  usedMark[hy * w + hx] = stamp
  // The first step back from the head is straight behind it, which is what
  // makes the head point the way it does.
  var back = (dir + 2) % 4
  var cx = hx, cy = hy, heading = back
  while (body.length < len) {
    var options = []
    var straight = heading
    var turns = [(heading + 1) % 4, (heading + 3) % 4]
    if (body.length === 1) options = [straight]
    else if (random() < turn) options = random() < 0.5 ? [turns[0], turns[1], straight] : [turns[1], turns[0], straight]
    else options = random() < 0.5 ? [straight, turns[0], turns[1]] : [straight, turns[1], turns[0]]
    // Hugging: most of the time the body turns toward whatever is already
    // there (the edge, other arrows, its own coils), so arrows nest into each
    // other and wind round themselves instead of leaving gaps.
    if (body.length > 1 && hug > 0 && random() < hug) {
      // Leaning on the edge and on other arrows is good; folding back
      // against its own body is not, or an arrow balls up into a block.
      var closed = function(o) {
        var nx = cx + DIRS[o][0], ny = cy + DIRS[o][1], n = 0
        for (var q = 0; q < 4; q++) {
          var ax = nx + DIRS[q][0], ay = ny + DIRS[q][1]
          if (ax === cx && ay === cy) continue
          if (ax < 0 || ay < 0 || ax >= w || ay >= h) { n++; continue }
          var ak = ay * w + ax
          if (usedMark[ak] === stamp) n -= 1.5
          else if (!mask[ak] || grid[ak] >= 0) n++
        }
        return n
      }
      var scored = options.map(function(o, i) { return { o: o, s: closed(o) * 4 - i } })
      scored.sort(function(a, b) { return b.s - a.s })
      options = scored.map(function(x) { return x.o })
    }
    var moved = false
    for (var i = 0; i < options.length; i++) {
      var o = DIRS[options[i]]
      var nx = cx + o[0], ny = cy + o[1]
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      var k = ny * w + nx
      if (!mask[k] || grid[k] >= 0 || usedMark[k] === stamp || laneMark[k] === stamp) continue
      body.push([nx, ny]); usedMark[k] = stamp
      cx = nx; cy = ny; heading = options[i]
      moved = true
      break
    }
    if (!moved) break
  }
  if (body.length < 2) return null
  body.reverse()
  return { cells: body, dir: dir }
}

// The arrows a set of cells would stand in front of.
function blocking(cells, lanes, w) {
  var hit = 0
  var mine = {}
  for (var i = 0; i < cells.length; i++) mine[cells[i][1] * w + cells[i][0]] = true
  for (var a = 0; a < lanes.length; a++) {
    var l = lanes[a]
    for (var j = 0; j < l.length; j++) if (mine[l[j]]) { hit++; break }
  }
  return hit
}

// Makes one board, a step at a time. A board under construction is a plain
// object, and each call to buildStep places at most one arrow, so the panel
// can spread the work over frames and never stall the shell. (Plain state
// rather than a generator: a generator suspended across frames is not safe in
// every Qt release.)
function startBuild(p, seed) {
  var st = {
    p: p, random: rng(seed), w: p.size, h: p.size,
    mask: makeMask(p.size, p.size, p.shape), cells: 0, grid: [], arrows: [], lanes: [],
    filled: 0, candidates: 1 + Math.round(p.greed * 11), free: [], where: [], misses: 0
  }
  for (var m = 0; m < st.mask.length; m++) if (st.mask[m]) st.cells++
  // The empty cells of the board, kept as a list with each cell's place in
  // it, so taking one out is a swap.
  for (var f = 0; f < st.w * st.h; f++) {
    st.grid.push(-1)
    st.where.push(-1)
    if (st.mask[f]) { st.where[f] = st.free.length; st.free.push(f) }
  }
  return st
}

function takeCell(st, k) {
  var i = st.where[k]
  if (i < 0) return
  var last = st.free.pop()
  if (last !== k) { st.free[i] = last; st.where[last] = i }
  st.where[k] = -1
}

// One placement. Returns true once the board is full enough or nothing more
// fits.
function buildStep(st) {
  var p = st.p, w = st.w, h = st.h, random = st.random
  if (st.holes) return fillStep(st)
  if (!(st.filled < p.fill * st.cells && st.free.length >= 2 && st.misses < 160)) {
    st.holes = st.free.slice()
    st.pass = 0
    return fillStep(st)
  }
  var best = null, bestScore = -1
  for (var c = 0; c < st.candidates; c++) {
    var at = st.free[Math.floor(random() * st.free.length)]
    var hx = at % w, hy = Math.floor(at / w)
    // Mostly short and middling arrows, now and then a long winding one.
    var len = p.minLen + Math.floor(Math.pow(random(), 2) * (p.maxLen - p.minLen + 1))
    var start = Math.floor(random() * 4)
    for (var r = 0; r < 4; r++) {
      var cand = growArrow(st.grid, st.mask, w, h, hx, hy, (start + r) % 4, len, p.turn, random, p.hug)
      if (!cand) continue
      var score = blocking(cand.cells, st.lanes, w) * 3 + cand.cells.length * 0.25 + random()
      if (score > bestScore) { best = cand; bestScore = score }
      break
    }
  }
  if (!best) { st.misses++; return false }
  st.misses = 0
  var id = st.arrows.length
  best.id = id
  st.arrows.push(best)
  for (var b = 0; b < best.cells.length; b++) {
    var bk = best.cells[b][1] * w + best.cells[b][0]
    st.grid[bk] = id
    takeCell(st, bk)
  }
  var l = lane(best, w, h), li = []
  for (var q = 0; q < l.length; q++) li.push(l[q][1] * w + l[q][0])
  st.lanes.push(li)
  st.filled += best.cells.length
  return false
}

// Filling in. Each leftover cell is joined onto the tail of an arrow beside
// it, or paired with a neighbour into a new short arrow; a change is kept
// only if the board can still be cleared. A tail can grow without moving its
// head, so the arrow still points the same way. One cell per step.
function fillStep(st) {
  var w = st.w, h = st.h
  while (st.holes.length === 0) {
    st.pass++
    var left = []
    for (var f = 0; f < w * h; f++) if (st.mask[f] && st.grid[f] < 0) left.push(f)
    if (left.length === 0 || st.pass > 6 || (left.length === st.lastLeft && st.pass > 3)) return true
    st.lastLeft = left.length
    st.holes = left
  }
  var k = st.holes.pop()
  if (st.grid[k] >= 0) return false
  var cx = k % w, cy = Math.floor(k / w)
  var board = { w: w, h: h, mask: st.mask, arrows: st.arrows }
  var order = [0, 1, 2, 3]
  for (var i = 3; i > 0; i--) { var j = Math.floor(st.random() * (i + 1)); var t = order[i]; order[i] = order[j]; order[j] = t }
  // Onto the tail of a neighbour.
  for (var a = 0; a < 4; a++) {
    var nx = cx + DIRS[order[a]][0], ny = cy + DIRS[order[a]][1]
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
    var id = st.grid[ny * w + nx]
    if (id < 0) continue
    var arrow = st.arrows[id]
    var tail = arrow.cells[0]
    if (tail[0] !== nx || tail[1] !== ny) continue
    if (st.pass <= 2 && arrow.cells.length >= st.p.maxLen + 2) continue // long enough, unless nothing else fits
    if (inLane(arrow, cx, cy, w, h)) continue
    arrow.cells.unshift([cx, cy])
    st.grid[k] = id
    if (solve(board).solvable) { takeCell(st, k); st.filled++; return false }
    arrow.cells.shift()
    st.grid[k] = -1
  }
  // Onto the head of a neighbour pointing straight at it: the arrow gets one
  // step longer the way it already points.
  for (var hd = 0; hd < 4; hd++) {
    var px = cx - DIRS[hd][0], py = cy - DIRS[hd][1]
    if (px < 0 || py < 0 || px >= w || py >= h) continue
    var pid = st.grid[py * w + px]
    if (pid < 0) continue
    var pa = st.arrows[pid], ph = pa.cells[pa.cells.length - 1]
    if (pa.dir !== hd || ph[0] !== px || ph[1] !== py) continue
    pa.cells.push([cx, cy])
    st.grid[k] = pid
    if (solve(board).solvable) { takeCell(st, k); st.filled++; return false }
    pa.cells.pop()
    st.grid[k] = -1
  }
  // A new two-cell arrow with an empty neighbour, pointing either way.
  for (var b = 0; b < 4; b++) {
    var mx = cx + DIRS[order[b]][0], my = cy + DIRS[order[b]][1]
    if (mx < 0 || my < 0 || mx >= w || my >= h) continue
    var mk = my * w + mx
    if (!st.mask[mk] || st.grid[mk] >= 0) continue
    var pairs = [[[cx, cy], [mx, my]], [[mx, my], [cx, cy]]]
    for (var q = 0; q < 2; q++) {
      var na = { id: st.arrows.length, cells: pairs[q], dir: dirOf(pairs[q]) }
      st.arrows.push(na)
      st.grid[k] = na.id; st.grid[mk] = na.id
      if (solve(board).solvable) { takeCell(st, k); takeCell(st, mk); st.filled += 2; return false }
      st.arrows.pop()
      st.grid[k] = -1; st.grid[mk] = -1
    }
  }
  // Borrow the tail cell of a long neighbour to make a pair with this one.
  for (var c = 0; c < 4; c++) {
    var bx = cx + DIRS[order[c]][0], by = cy + DIRS[order[c]][1]
    if (bx < 0 || by < 0 || bx >= w || by >= h) continue
    var bk = by * w + bx, bid = st.grid[bk]
    if (bid < 0) continue
    var lender = st.arrows[bid]
    if (lender.cells.length < 3 || lender.cells[0][0] !== bx || lender.cells[0][1] !== by) continue
    var taken = lender.cells.shift()
    var pairs2 = [[[cx, cy], [bx, by]], [[bx, by], [cx, cy]]]
    for (var r = 0; r < 2; r++) {
      var nb = { id: st.arrows.length, cells: pairs2[r], dir: dirOf(pairs2[r]) }
      st.arrows.push(nb)
      st.grid[k] = nb.id; st.grid[bk] = nb.id
      if (solve(board).solvable) { takeCell(st, k); st.filled++; return false }
      st.arrows.pop()
      st.grid[k] = -1; st.grid[bk] = bid
    }
    lender.cells.unshift(taken)
  }
  // Cut a neighbour where it passes by: its front part keeps its head and
  // takes this cell as its new tail, and its back part becomes an arrow of
  // its own.
  for (var e = 0; e < 4; e++) {
    var sx = cx + DIRS[order[e]][0], sy = cy + DIRS[order[e]][1]
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue
    var sid = st.grid[sy * w + sx]
    if (sid < 0) continue
    var cut = st.arrows[sid], at = -1
    for (var u = 0; u < cut.cells.length; u++) if (cut.cells[u][0] === sx && cut.cells[u][1] === sy) { at = u; break }
    if (at < 2 || at > cut.cells.length - 2) continue
    if (inLane(cut, cx, cy, w, h)) continue
    var back = cut.cells.slice(0, at)
    var rest = { id: st.arrows.length, cells: back, dir: dirOf(back) }
    var selfHit = false
    var bl = lane(rest, w, h)
    for (var z = 0; z < bl.length && !selfHit; z++)
      for (var y2 = 0; y2 < back.length; y2++) if (bl[z][0] === back[y2][0] && bl[z][1] === back[y2][1]) { selfHit = true; break }
    if (selfHit) continue
    var old = cut.cells
    cut.cells = [[cx, cy]].concat(old.slice(at))
    st.arrows.push(rest)
    for (var g = 0; g < back.length; g++) st.grid[back[g][1] * w + back[g][0]] = rest.id
    st.grid[k] = sid
    if (solve(board).solvable) { takeCell(st, k); st.filled++; return false }
    st.arrows.pop()
    cut.cells = old
    for (var g2 = 0; g2 < back.length; g2++) st.grid[back[g2][1] * w + back[g2][0]] = sid
    st.grid[k] = -1
  }
  // Or cut it the other way: its back part runs on into this cell and
  // becomes an arrow that points out of it, and its front keeps the head.
  for (var e2 = 0; e2 < 4; e2++) {
    var tx = cx + DIRS[order[e2]][0], ty = cy + DIRS[order[e2]][1]
    if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue
    var tid = st.grid[ty * w + tx]
    if (tid < 0) continue
    var cut2 = st.arrows[tid], at2 = -1
    for (var u2 = 0; u2 < cut2.cells.length; u2++) if (cut2.cells[u2][0] === tx && cut2.cells[u2][1] === ty) { at2 = u2; break }
    if (at2 < 0 || at2 > cut2.cells.length - 3) continue
    var nb2 = cut2.cells.slice(0, at2 + 1).concat([[cx, cy]])
    var na2 = { id: st.arrows.length, cells: nb2, dir: dirOf(nb2) }
    var hit2 = false, l2 = lane(na2, w, h)
    for (var z2 = 0; z2 < l2.length && !hit2; z2++)
      for (var y3 = 0; y3 < nb2.length; y3++) if (l2[z2][0] === nb2[y3][0] && l2[z2][1] === nb2[y3][1]) { hit2 = true; break }
    if (hit2) continue
    var old2 = cut2.cells
    cut2.cells = old2.slice(at2 + 1)
    st.arrows.push(na2)
    for (var g3 = 0; g3 < nb2.length; g3++) st.grid[nb2[g3][1] * w + nb2[g3][0]] = na2.id
    if (solve(board).solvable) { takeCell(st, k); st.filled++; return false }
    st.arrows.pop()
    cut2.cells = old2
    for (var g4 = 0; g4 < nb2.length - 1; g4++) st.grid[nb2[g4][1] * w + nb2[g4][0]] = tid
    st.grid[k] = -1
  }
  return false
}

function inLane(arrow, x, y, w, h) {
  var l = lane(arrow, w, h)
  for (var i = 0; i < l.length; i++) if (l[i][0] === x && l[i][1] === y) return true
  return false
}

function finishBuild(st) {
  var arrows = st.arrows
  // Order the arrows by where they sit, so ids say nothing about the answer.
  arrows.sort(function(a, b) {
    var ah = a.cells[a.cells.length - 1], bh = b.cells[b.cells.length - 1]
    return (ah[1] - bh[1]) || (ah[0] - bh[0])
  })
  for (var s = 0; s < arrows.length; s++) arrows[s].id = s
  return { w: st.w, h: st.h, mask: st.mask, arrows: arrows, cells: st.cells, filled: st.filled }
}

function buildOnce(p, seed) {
  var st = startBuild(p, seed)
  while (!buildStep(st)) {}
  return finishBuild(st)
}

// Pulls free arrows round by round. Returns whether the board empties, how
// many rounds it takes (the depth of the knot), and each arrow's round.
// Each arrow waits on whatever lies in its way out; peeling the ones that
// wait on nothing, round by round, is the same as pulling every free arrow
// each round, and it walks each way out only once. (This runs thousands of
// times while a level is made, so it keeps to flat arrays.)
function solve(board) {
  var w = board.w, h = board.h, arrows = board.arrows, n = arrows.length
  var grid = new Int32Array(w * h).fill(-1)
  for (var i = 0; i < n; i++) {
    var c = arrows[i].cells
    for (var k = 0; k < c.length; k++) grid[c[k][1] * w + c[k][0]] = i
  }
  var waits = new Int32Array(n)
  var seen = new Int32Array(n).fill(-1)
  var by = []
  for (var b = 0; b < n; b++) by.push([])
  for (var a = 0; a < n; a++) {
    var ar = arrows[a], hd = ar.cells[ar.cells.length - 1], d = DIRS[ar.dir]
    var x = hd[0] + d[0], y = hd[1] + d[1]
    while (x >= 0 && y >= 0 && x < w && y < h) {
      var o = grid[y * w + x]
      if (o >= 0 && o !== a && seen[o] !== a) { seen[o] = a; waits[a]++; by[o].push(a) }
      x += d[0]; y += d[1]
    }
  }
  var round = {}
  var now = []
  for (var f = 0; f < n; f++) if (waits[f] === 0) now.push(f)
  var firstFree = now.length, depth = 0, left = n
  while (now.length > 0) {
    depth++
    var next = []
    for (var q = 0; q < now.length; q++) {
      var id = now[q]
      round[arrows[id].id] = depth
      left--
      var list = by[id]
      for (var r = 0; r < list.length; r++) if (--waits[list[r]] === 0) next.push(list[r])
    }
    now = next
  }
  if (left > 0) return { solvable: false, depth: depth, rounds: round, firstFree: firstFree }
  return { solvable: true, depth: depth, rounds: round, firstFree: firstFree }
}

function occupancy(board) {
  var grid = []
  for (var g = 0; g < board.w * board.h; g++) grid.push(-1)
  for (var i = 0; i < board.arrows.length; i++) {
    var a = board.arrows[i]
    for (var k = 0; k < a.cells.length; k++) grid[a.cells[k][1] * board.w + a.cells[k][0]] = a.id
  }
  return grid
}

// The id of the first arrow in front of this one, or -1 when its way out is
// clear. With the distance it can travel before it hits.
function blockerOf(arrow, grid, w, h) {
  return pullResult(arrow, grid, w, h).blocker
}

function pullResult(arrow, grid, w, h) {
  var l = lane(arrow, w, h)
  for (var i = 0; i < l.length; i++) {
    var id = grid[l[i][1] * w + l[i][0]]
    if (id >= 0 && id !== arrow.id) return { blocker: id, travel: i, cell: l[i], lane: l.length }
  }
  return { blocker: -1, travel: l.length, cell: null, lane: l.length }
}

// How hard a board is to read: many arrows, few of them free at the start,
// and a deep chain of arrows waiting on each other.
function hardness(board, s) {
  var n = board.arrows.length
  // The depth counts most: a long chain of arrows waiting on each other
  // means few choices at every step, which is what makes you search.
  return s.depth * 5 + n + (n - s.firstFree) * 1.5
}

// The level for a number: the hardest of a few seeded boards, checked. A
// level maker is a plain object too: step() does one placement and returns
// true when the level is ready in .board. makeLevel runs one straight through.
function levelMaker(level) {
  var p = difficulty(level)
  var mk = { p: p, t: 0, st: null, best: null, bestSolve: null, bestHard: -1, bestMiss: 0, board: null }
  mk.step = function() {
    if (mk.board) return true
    if (!mk.st) {
      // A board with a hole is never the answer while more seeds can try.
      var holed = !mk.best || mk.best.filled < mk.best.cells
      if (mk.t >= p.tries && (!holed || mk.t >= p.tries + 12)) {
        if (mk.best && polishStep(mk)) return false
        finishLevel(mk); return true
      }
      mk.st = startBuild(p, (p.level * 7919 + mk.t * 104729) >>> 0)
    }
    if (!buildStep(mk.st)) return false
    var board = finishBuild(mk.st)
    mk.st = null
    mk.t++
    var s = solve(board)
    if (s.solvable && board.arrows.length >= 2) {
      var hard = hardness(board, s)
      // Closest to the target wins, and falling short counts double.
      var miss = hard >= p.target ? hard - p.target : (p.target - hard) * 2
      // A hole is worse than any miss.
      miss += (board.cells - board.filled) * 1000
      // Too few arrows is a miss too: each level must have clearly more.
      var short = p.arrows * 0.95 - board.arrows.length
      if (short > 0) miss += short * 60
      if (!mk.best || miss < mk.bestMiss) { mk.best = board; mk.bestSolve = s; mk.bestHard = hard; mk.bestMiss = miss }
    }
    return false
  }
  return mk
}

// Tightening. The chosen board is packed full, so its cells never change;
// what can change is which end of an arrow is its head. Turning an arrow
// round keeps the board full, and the turn is kept only when the board can
// still be cleared and is harder for it, up to the level's target. This is
// how levels keep getting harder once the grid is as big as it gets. A few
// turns per step, so the panel never stalls.
function polishStep(mk) {
  var p = mk.p
  if (mk.polished === undefined) { mk.polished = 0; mk.prand = rng((p.level * 2654435761) >>> 0) }
  if (mk.polished >= p.polish || mk.bestHard >= p.target) return false
  var b = mk.best, n = b.arrows.length
  for (var k = 0; k < 3 && mk.polished < p.polish; k++, mk.polished++) {
    var a = b.arrows[Math.floor(mk.prand() * n)]
    if (a.cells.length < 2) continue
    a.cells.reverse(); var old = a.dir; a.dir = dirOf(a.cells)
    var self = false, l = lane(a, b.w, b.h)
    for (var q = 0; q < l.length && !self; q++)
      for (var c = 0; c < a.cells.length; c++) if (a.cells[c][0] === l[q][0] && a.cells[c][1] === l[q][1]) { self = true; break }
    var s = self ? null : solve(b), hard = s && s.solvable ? hardness(b, s) : -1
    if (hard >= mk.bestHard && hard <= p.target * 1.1) { mk.bestHard = hard; mk.bestSolve = s }
    else { a.cells.reverse(); a.dir = old }
  }
  return true
}

function finishLevel(mk) {
  var p = mk.p
  if (!mk.best) { mk.best = fallback(p); mk.bestSolve = solve(mk.best); mk.bestHard = hardness(mk.best, mk.bestSolve) }
  var best = mk.best
  best.level = p.level
  best.shape = p.shape
  best.boss = p.boss
  best.depth = mk.bestSolve.depth
  best.firstFree = mk.bestSolve.firstFree
  best.hardness = mk.bestHard
  mk.board = best
}

function makeLevel(level) {
  var mk = levelMaker(level)
  while (!mk.step()) {}
  return mk.board
}

// A board that is always right, should every seeded try fail: a column of
// straight arrows that each wait for the one in front.
function fallback(p) {
  var w = p.size, h = p.size
  var arrows = []
  for (var y = 0; y + 1 < h; y += 2) arrows.push({ id: arrows.length, cells: [[0, y], [1, y]], dir: 1 })
  var mask = []
  for (var i = 0; i < w * h; i++) mask.push(true)
  return { w: w, h: h, mask: mask, arrows: arrows, cells: w * h, filled: arrows.length * 2 }
}

// ---------- play
//
// A game is a board plus which arrows are still on it and how many hearts
// are left. These functions return what happened and leave drawing to QML.

function newGame(level, hearts) {
  return gameFrom(makeLevel(level), hearts)
}

// A fresh game on a board made elsewhere (the level maker runs in a worker).
function gameFrom(board, hearts) {
  return {
    level: board.level,
    board: board,
    grid: occupancy(board),
    alive: board.arrows.map(function() { return true }),
    left: board.arrows.length,
    hearts: hearts === undefined ? 3 : hearts,
    mistakes: 0,
    moves: 0
  }
}

// Pull arrow id. Returns { ok, blocker, travel, lane } and updates the game:
// an arrow that leaves is gone at once, a blocked pull costs a heart.
function pull(game, id) {
  if (!game || id < 0 || id >= game.board.arrows.length || !game.alive[id] || game.hearts <= 0)
    return { ok: false, ignored: true }
  var a = game.board.arrows[id]
  var r = pullResult(a, game.grid, game.board.w, game.board.h)
  game.moves++
  if (r.blocker >= 0) {
    game.hearts--
    game.mistakes++
    return { ok: false, blocker: r.blocker, travel: r.travel, lane: r.lane, lost: game.hearts <= 0 }
  }
  game.alive[id] = false
  game.left--
  for (var k = 0; k < a.cells.length; k++) game.grid[a.cells[k][1] * game.board.w + a.cells[k][0]] = -1
  return { ok: true, travel: r.travel, lane: r.lane, won: game.left === 0 }
}

function arrowAt(game, x, y) {
  if (!game || x < 0 || y < 0 || x >= game.board.w || y >= game.board.h) return -1
  return game.grid[y * game.board.w + x]
}

// An arrow that can leave now, nearest the given arrow (for the hint).
function hint(game, near) {
  var best = -1, bestDist = 1e9
  var from = near >= 0 && game.alive[near] ? headOf(game.board.arrows[near]) : [game.board.w / 2, game.board.h / 2]
  for (var i = 0; i < game.board.arrows.length; i++) {
    if (!game.alive[i]) continue
    var a = game.board.arrows[i]
    if (blockerOf(a, game.grid, game.board.w, game.board.h) >= 0) continue
    var hd = headOf(a)
    var dist = Math.abs(hd[0] - from[0]) + Math.abs(hd[1] - from[1])
    if (dist < bestDist) { best = i; bestDist = dist }
  }
  return best
}

function headOf(arrow) { return arrow.cells[arrow.cells.length - 1] }

// Keyboard selection: from the selected arrow, the nearest live arrow whose
// head lies in the pressed direction. dx, dy are -1, 0 or 1 on screen.
function step(game, from, dx, dy) {
  var arrows = game.board.arrows
  if (from < 0 || !game.alive[from]) return nearest(game, [game.board.w / 2, game.board.h / 2])
  var o = headOf(arrows[from])
  var best = -1, bestCost = 1e9
  for (var i = 0; i < arrows.length; i++) {
    if (i === from || !game.alive[i]) continue
    var cost = Infinity
    // Measure to every cell, so a long arrow can be reached by any part.
    var cells = arrows[i].cells
    for (var k = 0; k < cells.length; k++) {
      var vx = cells[k][0] - o[0], vy = cells[k][1] - o[1]
      var along = vx * dx + vy * dy
      if (along <= 0) continue
      var across = Math.abs(vx * dy - vy * dx)
      if (across > along * 1.6 + 0.5) continue
      var c = along + across * 2.2
      if (c < cost) cost = c
    }
    if (cost < bestCost) { best = i; bestCost = cost }
  }
  return best >= 0 ? best : from
}

function nearest(game, point) {
  var best = -1, bestDist = 1e9
  for (var i = 0; i < game.board.arrows.length; i++) {
    if (!game.alive[i]) continue
    var cells = game.board.arrows[i].cells
    for (var k = 0; k < cells.length; k++) {
      var d = Math.abs(cells[k][0] - point[0]) + Math.abs(cells[k][1] - point[1])
      if (d < bestDist) { best = i; bestDist = d }
    }
  }
  return best
}

// ---------- the keyboard cursor
//
// The keys move a cursor one cell at a time, so where it goes is never a
// surprise: the arrow under it lights up. Cells already emptied are skipped,
// and if the row runs out, the cursor goes to the nearest arrow that way.
function cursorMove(game, at, dx, dy) {
  var w = game.board.w, h = game.board.h
  if (!at) return startCursor(game)
  var x = at[0] + dx, y = at[1] + dy
  while (x >= 0 && y >= 0 && x < w && y < h) {
    if (arrowAt(game, x, y) >= 0) return [x, y]
    x += dx; y += dy
  }
  // Nothing straight ahead: the nearest live cell in that direction.
  var best = null, bestCost = 1e9
  for (var cy = 0; cy < h; cy++) for (var cx = 0; cx < w; cx++) {
    if (arrowAt(game, cx, cy) < 0) continue
    var vx = cx - at[0], vy = cy - at[1]
    var along = vx * dx + vy * dy
    if (along <= 0) continue
    var cost = along + Math.abs(vx * dy - vy * dx) * 2
    if (cost < bestCost) { best = [cx, cy]; bestCost = cost }
  }
  return best || at
}

// The live cell nearest a point, or null on an empty board.
function nearestCell(game, point) {
  var w = game.board.w, h = game.board.h, best = null, bestDist = 1e9
  for (var cy = 0; cy < h; cy++) for (var cx = 0; cx < w; cx++) {
    if (arrowAt(game, cx, cy) < 0) continue
    var d = Math.abs(cx - point[0]) + Math.abs(cy - point[1])
    if (d < bestDist) { best = [cx, cy]; bestDist = d }
  }
  return best
}

function startCursor(game) {
  return nearestCell(game, [Math.floor(game.board.w / 2), Math.floor(game.board.h / 2)])
}

// ---------- motion
//
// An arrow is drawn as a stretch of its "track": its own cells, then its
// lane, then on past the edge until the whole arrow is off the board. s runs
// along the track in cells, 0 at the tail.

function track(arrow, w, h) {
  var pts = arrow.cells.map(function(c) { return [c[0], c[1]] })
  var d = DIRS[arrow.dir]
  var head = pts[pts.length - 1]
  var beyond = lane(arrow, w, h).length + arrow.cells.length + 2
  for (var i = 1; i <= beyond; i++) pts.push([head[0] + d[0] * i, head[1] + d[1] * i])
  return pts
}

function pointAt(pts, s) {
  if (s <= 0) return [pts[0][0], pts[0][1]]
  var last = pts.length - 1
  if (s >= last) return [pts[last][0], pts[last][1]]
  var i = Math.floor(s), f = s - i
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]
}

// The points of the track between s0 and s1, corners included.
function span(pts, s0, s1) {
  var out = [pointAt(pts, s0)]
  for (var i = Math.floor(s0) + 1; i < s1 && i < pts.length; i++) out.push([pts[i][0], pts[i][1]])
  out.push(pointAt(pts, s1))
  return out
}

function easeOut(t) { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3) }
function easeInOut(t) { t = Math.max(0, Math.min(1, t)); return 0.5 - 0.5 * Math.cos(Math.PI * t) }

// Where the tail and head of a leaving arrow are at time t (0 to 1). The head
// is pulled first and gathers speed, while the tail holds a beat longer, so
// the arrow draws out thin like a cord pulled taut, then slips free and
// whips away after its head.
function escapeSpan(len, distance, t) {
  var lag = 0.26
  var head = (len - 1) + distance * easeInOut(t / (1 - lag * 0.35))
  var tail = distance * easeInOut((t - lag) / (1 - lag))
  return [tail, Math.max(head, tail + len - 1)]
}

// A blocked arrow: it lurches forward to the one in its way, then springs
// back. travel is how many free cells it had.
function bumpOffset(travel, t) {
  var reach = travel + 0.32
  if (t < 0.4) return reach * easeOut(t / 0.4)
  return reach * (1 - easeOut((t - 0.4) / 0.6))
}

// ---------- saved progress

function parseProgress(text) {
  var out = { level: 1, unlocked: 1, cleared: 0, perfect: 0 }
  var data
  try { data = JSON.parse(String(text || "")) } catch (e) { return out }
  if (!data || typeof data !== "object" || Array.isArray(data)) return out
  out.unlocked = clampInt(data.unlocked, 1, 100000)
  out.level = Math.min(out.unlocked, clampInt(data.level, 1, 100000))
  out.cleared = clampInt(data.cleared, 0, 10000000)
  out.perfect = clampInt(data.perfect, 0, 10000000)
  return out
}

function serialiseProgress(p) {
  return JSON.stringify({ level: p.level, unlocked: p.unlocked, cleared: p.cleared, perfect: p.perfect }) + "\n"
}

function fallbackLevel(level) {
  var p = difficulty(level)
  var b = fallback(p)
  var s = solve(b)
  b.level = p.level; b.shape = "square"; b.boss = false; b.depth = s.depth; b.firstFree = s.firstFree; b.hardness = hardness(b, s)
  return b
}

export {
  DIRS, fallbackLevel, rng, difficulty, makeMask, lane, dirOf, buildOnce, startBuild, buildStep, finishBuild, levelMaker, hardness, solve, occupancy, pullResult, makeLevel, newGame, gameFrom, pull, arrowAt, hint, step, nearest, cursorMove, nearestCell, startCursor, headOf, track, pointAt, span, easeOut, easeInOut, escapeSpan, bumpOffset, parseProgress, serialiseProgress
}
