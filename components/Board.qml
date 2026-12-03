pragma ComponentBehavior: Bound

import QtQuick
import qs.Commons
import "../Model.mjs" as Model

// The board: draws the arrows, takes the mouse, and plays the two motions.
// A pulled arrow that is free is drawn out along its own path like a cord
// yanked from a knot: the head goes first, the body stretches thin behind it,
// then the tail whips through and it is gone. A blocked one lurches into
// whatever is in its way and springs back, both of them flashing.
Item {
  id: root

  property var game: null
  property int revision: 0
  property int selected: -1
  property int hovered: -1
  property var hoverCell: null
  property var cursorCell: null
  property int hinted: -1
  property bool showCursor: false
  property bool interactive: true

  property color foreground: "#c0caf5"
  property color accent: "#7aa2f7"
  property color urgent: "#f7768e"

  signal pullRequested(int id)
  signal hoverChanged(int id)
  signal mouseMoved()

  // While the keyboard plays, the mouse is asleep: nothing lights under it
  // until it really moves again.
  property real lastX: -1
  property real lastY: -1
  property real wakeX: -1
  property real wakeY: -1

  readonly property int cols: game ? game.board.w : 1
  readonly property int rows: game ? game.board.h : 1
  // A margin of one cell round the grid, where arrows are seen leaving.
  // Small boards stay a comfortable size instead of filling the panel.
  readonly property real cell: Math.floor(Math.min(width / (cols + 1.2), height / (rows + 1.2), Style.space(54)))
  readonly property real originX: Math.round((width - cell * cols) / 2)
  readonly property real originY: Math.round((height - cell * rows) / 2)

  // Motions in flight: { kind: "escape" | "bump", id, start, duration, ... }
  property var motions: []
  property real shake: 0
  readonly property bool moving: motions.length > 0 || shake > 0

  function now() { return Date.now() }

  function release(id, travel) {
    if (!game) return
    var a = game.board.arrows[id]
    var distance = travel + a.cells.length + 1
    var m = motions.slice()
    m.push({ kind: "escape", id: id, start: now(), duration: Style.duration(Math.max(240, Math.min(300, 220 + distance * 5))), distance: distance })
    motions = m
    canvas.requestPaint()
  }

  function bump(id, travel, blocker) {
    var m = motions.filter(function(x) { return !(x.kind === "bump" && x.id === id) })
    m.push({ kind: "bump", id: id, start: now(), duration: Style.duration(280), travel: travel, blocker: blocker })
    motions = m
    shakeAnim.restart()
    canvas.requestPaint()
  }

  function clearMotions() { motions = []; canvas.requestPaint() }

  function progressOf(m, t) { return m.duration <= 0 ? 1 : Math.min(1, (t - m.start) / m.duration) }

  onRevisionChanged: {
    if (hovered >= 0 && game && !game.alive[hovered]) hovered = -1
    canvas.requestPaint()
  }
  onSelectedChanged: canvas.requestPaint()
  onHoveredChanged: canvas.requestPaint()
  onHintedChanged: canvas.requestPaint()
  onShowCursorChanged: {
    if (showCursor) { wakeX = lastX; wakeY = lastY }
    canvas.requestPaint()
  }
  onGameChanged: { motions = []; canvas.requestPaint() }
  onForegroundChanged: canvas.requestPaint()
  onAccentChanged: canvas.requestPaint()
  onWidthChanged: canvas.requestPaint()
  onHeightChanged: canvas.requestPaint()

  SequentialAnimation {
    id: shakeAnim
    NumberAnimation { target: root; property: "shake"; to: 1; duration: Style.duration(60); easing.type: Easing.OutCubic }
    NumberAnimation { target: root; property: "shake"; to: 0; duration: Style.duration(180); easing.type: Easing.OutCubic }
  }

  FrameAnimation {
    running: root.moving || root.hinted >= 0
    onTriggered: canvas.requestPaint()
  }

  Canvas {
    id: canvas
    anchors.fill: parent
    // A sideways tremor on a blocked pull, a few pixels at most.
    transform: Translate { x: Math.sin(root.shake * Math.PI * 3) * root.shake * Math.max(2, root.cell * 0.08) }
    renderStrategy: Canvas.Cooperative

    function px(p) { return [root.originX + (p[0] + 0.5) * root.cell, root.originY + (p[1] + 0.5) * root.cell] }

    function rgba(c, a) { return "rgba(" + Math.round(c.r * 255) + "," + Math.round(c.g * 255) + "," + Math.round(c.b * 255) + "," + a + ")" }

    function mix(a, b, f) { return Qt.rgba(a.r + (b.r - a.r) * f, a.g + (b.g - a.g) * f, a.b + (b.b - a.b) * f, 1) }

    // How far past the grid's edge a point is, in cells (0 inside).
    function outside(p) {
      var dx = Math.max(-0.5 - p[0], p[0] - (root.cols - 0.5), 0)
      var dy = Math.max(-0.5 - p[1], p[1] - (root.rows - 0.5), 0)
      return Math.max(dx, dy)
    }

    function stroke(ctx, pts, color, alpha, widthCells, head) {
      if (pts.length < 2) return
      var s = px(pts[0])
      ctx.beginPath()
      ctx.moveTo(s[0], s[1])
      for (var i = 1; i < pts.length; i++) { var q = px(pts[i]); ctx.lineTo(q[0], q[1]) }
      ctx.lineWidth = Math.max(1.5, root.cell * widthCells)
      ctx.strokeStyle = rgba(color, alpha)
      ctx.stroke()
      if (!head) return
      // The head: a chevron made solid, set on the end of the line.
      var a = pts[pts.length - 2], b = pts[pts.length - 1]
      var dx = b[0] - a[0], dy = b[1] - a[1]
      var len = Math.sqrt(dx * dx + dy * dy)
      if (len < 1e-6) return
      dx /= len; dy /= len
      var tip = px([b[0] + dx * 0.3, b[1] + dy * 0.3])
      var size = root.cell * 0.34
      var nx = -dy, ny = dx
      ctx.beginPath()
      ctx.moveTo(tip[0], tip[1])
      ctx.lineTo(tip[0] - dx * size + nx * size * 0.78, tip[1] - dy * size + ny * size * 0.78)
      ctx.lineTo(tip[0] - dx * size * 0.62, tip[1] - dy * size * 0.62)
      ctx.lineTo(tip[0] - dx * size - nx * size * 0.78, tip[1] - dy * size - ny * size * 0.78)
      ctx.closePath()
      ctx.fillStyle = rgba(color, alpha)
      ctx.fill()
    }

    onPaint: {
      var ctx = getContext("2d")
      ctx.reset()
      if (!root.game || root.cell <= 0) return
      var g = root.game, b = g.board
      var t = root.now()
      ctx.lineCap = "round"
      ctx.lineJoin = "round"

      // The board's dots: where arrows can sit.
      ctx.fillStyle = rgba(root.foreground, 0.11)
      var r = Math.max(1, root.cell * 0.055)
      for (var y = 0; y < b.h; y++)
        for (var x = 0; x < b.w; x++) {
          if (!b.mask[y * b.w + x]) continue
          var c = px([x, y])
          ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, Math.PI * 2); ctx.fill()
        }

      var byId = {}
      var live = []
      for (var mi = 0; mi < root.motions.length; mi++) {
        var m = root.motions[mi]
        if (progressOf(m, t) < 1) { live.push(m); byId[m.kind + m.id] = m }
      }
      var flash = {}
      for (var fi = 0; fi < live.length; fi++)
        if (live[fi].kind === "bump") {
          var fp = progressOf(live[fi], t)
          var f = fp < 0.4 ? fp / 0.4 : 1 - (fp - 0.4) / 0.6
          flash[live[fi].id] = Math.max(flash[live[fi].id] || 0, f)
          flash[live[fi].blocker] = Math.max(flash[live[fi].blocker] || 0, f * 0.8)
        }
      var pulse = 0.5 + 0.5 * Math.sin(t / 160)

      for (var i = 0; i < b.arrows.length; i++) {
        var a = b.arrows[i]
        var esc = byId["escape" + i]
        if (!g.alive[i] && !esc) continue
        var len = a.cells.length
        var pts = Model.track(a, b.w, b.h)
        var color = root.foreground
        var alpha = 0.92
        var width = 0.18
        if (i === root.hinted) { color = root.accent; alpha = 0.55 + 0.45 * pulse }
        if ((i === root.hovered && !root.showCursor) || (root.showCursor && i === root.selected)) { color = root.accent; alpha = 1 } // only the arrow itself lights up, same size, nothing around it
        if (flash[i] > 0) color = mix(color, root.urgent, Math.min(1, flash[i] * 1.4))

        if (esc) {
          var p = progressOf(esc, t)
          var se = Model.escapeSpan(len, esc.distance, p)
          // Pulled taut: thinner the more it stretches, fading as it goes.
          var stretch = (se[1] - se[0]) / Math.max(1, len - 1)
          var span = Model.span(pts, se[0], se[1])
          var fade = Math.max(0, 1 - Math.max(0, outside(Model.pointAt(pts, se[0])) - 0.1) / 2.2)
          stroke(ctx, span, root.accent, 0.95 * Math.min(1, fade + 0.15), width / Math.sqrt(Math.max(1, stretch)), true)
          // Where it slips out of the board, a ring opens and fades.
          var lanePts = Model.lane(a, b.w, b.h)
          var hd = Model.headOf(a), dd = Model.DIRS[a.dir]
          var edgeAt = (len - 1) + lanePts.length + 0.5
          var crossed = (se[1] - edgeAt) / Math.max(1, esc.distance)
          if (crossed > 0) {
            var k2 = Math.min(1, crossed * 2.2)
            var ex = px([hd[0] + dd[0] * (lanePts.length + 0.5), hd[1] + dd[1] * (lanePts.length + 0.5)])
            ctx.beginPath()
            ctx.arc(ex[0], ex[1], root.cell * (0.15 + 0.5 * k2), 0, Math.PI * 2)
            ctx.lineWidth = Math.max(1, root.cell * 0.07 * (1 - k2))
            ctx.strokeStyle = rgba(root.accent, 0.7 * (1 - k2))
            ctx.stroke()
          }
          continue
        }
        var bm = byId["bump" + i]
        var off = bm ? Model.bumpOffset(bm.travel, progressOf(bm, t)) : 0
        var shown = Model.span(pts, off, len - 1 + off)
        stroke(ctx, shown, color, alpha, width, true)
      }

      if (live.length !== root.motions.length) Qt.callLater(function() {
        var t2 = root.now()
        root.motions = root.motions.filter(function(x) { return root.progressOf(x, t2) < 1 })
      })
    }
  }

  // Where the keyboard cursor sits: a small dot on the arrow's own line,
  // gliding from cell to cell.
  Rectangle {
    id: cursorDot
    readonly property real size: Math.max(4, Math.round(root.cell * 0.34))
    visible: root.showCursor && root.cursorCell !== null && root.selected >= 0
    width: size; height: size; radius: size / 2
    color: root.foreground
    x: root.cursorCell ? root.originX + (root.cursorCell[0] + 0.5) * root.cell - size / 2 : 0
    y: root.cursorCell ? root.originY + (root.cursorCell[1] + 0.5) * root.cell - size / 2 : 0
    Behavior on x { enabled: cursorDot.visible; NumberAnimation { duration: Style.duration(90); easing.type: Easing.OutCubic } }
    Behavior on y { enabled: cursorDot.visible; NumberAnimation { duration: Style.duration(90); easing.type: Easing.OutCubic } }
  }

  MouseArea {
    anchors.fill: parent
    hoverEnabled: true
    enabled: root.interactive
    cursorShape: root.hovered >= 0 && !root.showCursor ? Qt.PointingHandCursor : Qt.ArrowCursor
    function idAt(mx, my) {
      if (!root.game || root.cell <= 0) return -1
      var cx = Math.floor((mx - root.originX) / root.cell)
      var cy = Math.floor((my - root.originY) / root.cell)
      return Model.arrowAt(root.game, cx, cy)
    }
    onPositionChanged: function(mouse) {
      root.lastX = mouse.x; root.lastY = mouse.y
      if (root.showCursor) {
        if (root.wakeX < 0) { root.wakeX = mouse.x; root.wakeY = mouse.y; return }
        if (Math.abs(mouse.x - root.wakeX) + Math.abs(mouse.y - root.wakeY) < 8) return
        root.mouseMoved()
      }
      var id = idAt(mouse.x, mouse.y)
      root.hoverCell = [Math.floor((mouse.x - root.originX) / root.cell), Math.floor((mouse.y - root.originY) / root.cell)]
      if (id !== root.hovered) { root.hovered = id; root.hoverChanged(id) }
    }
    onExited: { root.hovered = -1; root.hoverCell = null; root.hoverChanged(-1) }
    onClicked: function(mouse) {
      root.mouseMoved()
      var id = idAt(mouse.x, mouse.y)
      if (id >= 0) root.pullRequested(id)
    }
  }
}
