pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.mjs" as Model
import "components"

// Knot: a puzzle in the bar. Every arrow wants out, but an arrow can only
// leave when nothing stands between its head and the edge. Pull them in the
// right order to untie the board. Levels never run out and slowly get
// harder; each is made a slice at a time and proven solvable before it is
// shown.
Panel {
  id: root

  moduleName: "io.github.itscallssh.knot"
  ipcTarget: "io.github.itscallssh.knot"

  readonly property color fg: bar && bar.foreground ? bar.foreground : Commons.Color.foreground
  readonly property color accent: Commons.Color.accent
  readonly property color urgent: Commons.Color.urgent
  readonly property color muted: Qt.rgba(fg.r, fg.g, fg.b, 0.55)
  readonly property string fontFamily: bar && bar.fontFamily ? String(bar.fontFamily) : (Style.font.family || "")

  readonly property string stateDir: (Quickshell.env("XDG_STATE_HOME") || (Quickshell.env("HOME") + "/.local/state")) + "/omarchy-knot"

  property var progress: Model.parseProgress("")
  property bool progressLoaded: false
  property var boards: ({})
  property real requestedAt: 0

  property var game: null
  property int revision: 0
  property int selected: -1
  // The keyboard cursor: a cell. The arrow under it is the selected one.
  property var cursor: null
  function placeCursor(c) { cursor = c; selected = c && game ? Model.arrowAt(game, c[0], c[1]) : -1 }
  property int hinted: -1
  property bool keyboardUsed: false
  // "loading", "playing", "won" or "lost"
  property string phase: "loading"
  // The board lives in the panel, which is only built while it is open.
  property Item boardItem: null

  readonly property int level: progress.level
  readonly property int hearts: game ? (revision, game.hearts) : 3
  readonly property int remaining: game ? (revision, game.left) : 0
  readonly property int total: game ? game.board.arrows.length : 0

  Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  function fmt(n) {
    var s = Commons.I18n.formatNumber(n)
    return s === undefined || s === null ? String(n) : String(s)
  }
  function fill(template, values) {
    return String(template).replace(/%(\d)/g, function(m, d) {
      var v = values[Number(d) - 1]
      return v === undefined ? m : String(v)
    })
  }

  // ---------- levels

  // Levels are made a slice at a time, a few milliseconds per tick, so even
  // the biggest board never holds up a frame.
  property var job: null
  property int jobLevel: 0

  Timer {
    id: maker
    interval: 16
    repeat: true
    running: root.job !== null
    onTriggered: {
      // A lighter slice while arrows are moving, so motion stays smooth, and
      // a bigger one while the player is waiting on this very board.
      var waiting = root.phase === "loading" && root.jobLevel === root.level
      var until = Date.now() + (root.boardItem && root.boardItem.moving ? 3 : (waiting ? 11 : 5))
      var mk = root.job, done = false
      try {
        do done = mk.step(); while (!done && Date.now() < until)
      } catch (e) {
        // Never leave the player waiting on a board that can't be made.
        console.warn("knot: level " + root.jobLevel + " failed to build: " + e)
        mk.board = Model.fallbackLevel(root.jobLevel)
        done = true
      }
      if (!done) return
      var n = root.jobLevel
      root.job = null
      root.jobLevel = 0
      root.made(n, mk.board)
    }
  }

  function made(n, b) {
    if (Quickshell.env("KNOT_DEBUG") === "1") console.log("KNOT_MADE " + n + " " + (Date.now() - requestedAt) + "ms")
    if (!b || !b.arrows) return
    var next = Object.assign({}, boards)
    next[n] = b
    // Keep a few around: this one, the next, and a step back.
    for (var k in next) if (Math.abs(Number(k) - level) > 2) delete next[k]
    boards = next
    if (phase === "loading" && n === level) startLevel()
    prefetch()
  }

  function request(n) {
    if (n < 1 || boards[n] || jobLevel === n) return
    // The level the player is waiting on comes first.
    if (job !== null && n !== level && jobLevel === level) return
    jobLevel = n
    requestedAt = Date.now()
    if (Quickshell.env("KNOT_DEBUG") === "1") console.log("KNOT_REQUEST " + n)
    job = Model.levelMaker(n)
  }

  function prefetch() {
    if (!boards[level]) request(level)
    else if (!boards[level + 1]) request(level + 1)
  }

  function startLevel() {
    var b = boards[level]
    if (!b) { phase = "loading"; game = null; request(level); return }
    endTimer.stop()
    game = Model.gameFrom(JSON.parse(JSON.stringify(b)), 3)
    revision++
    phase = "playing"
    hinted = -1
    placeCursor(Model.startCursor(game))
    if (boardItem) boardItem.clearMotions()
    prefetch()
  }

  function goTo(n) {
    n = Math.max(1, Math.min(progress.unlocked, n))
    if (n === level && phase !== "won" && phase !== "lost") return
    var p = Object.assign({}, progress)
    p.level = n
    progress = p
    saveProgress()
    startLevel()
  }

  // ---------- play

  function pull(id) {
    if (phase !== "playing" || !game || id < 0) return
    hinted = -1
    var r = Model.pull(game, id)
    if (r.ignored) return
    revision++
    if (r.ok) {
      if (boardItem) boardItem.release(id, r.travel)
      // The cursor stays put if an arrow is still under it, or else steps to
      // the nearest one, so you can keep pulling without hunting.
      if (!cursor || Model.arrowAt(game, cursor[0], cursor[1]) < 0) placeCursor(cursor ? Model.nearestCell(game, cursor) : Model.startCursor(game))
      else placeCursor(cursor)
      if (r.won) win()
    } else {
      if (boardItem) boardItem.bump(id, r.travel, r.blocker)
      if (r.lost) lose()
    }
  }

  function win() {
    var p = Object.assign({}, progress)
    p.cleared = p.cleared + 1
    if (game.mistakes === 0) p.perfect = p.perfect + 1
    p.unlocked = Math.max(p.unlocked, level + 1)
    progress = p
    // On disk the next level is already the current one, so a restart of
    // the shell picks up where the player is going, not where they were.
    var ahead = Object.assign({}, p)
    ahead.level = level + 1
    if (progressFile.path !== "") progressFile.setText(Model.serialiseProgress(ahead))
    endTimer.next = "won"
    endTimer.restart()
  }

  function lose() {
    endTimer.next = "lost"
    endTimer.restart()
  }

  // Let the last arrow finish leaving (or the last bump settle) first.
  Timer {
    id: endTimer
    property string next: ""
    interval: Style.duration(340)
    onTriggered: root.phase = next
  }

  function nextLevel() { goTo(level + 1) }
  function restart() { startLevel() }

  function showHint() {
    if (phase !== "playing" || !game) return
    hinted = Model.hint(game, selected)
    if (hinted >= 0) { placeCursor(Model.headOf(game.board.arrows[hinted])); keyboardUsed = true }
  }

  function move(dx, dy) {
    if (phase !== "playing" || !game) return
    // The board is a picture, not text: left is left in every language.
    if (LayoutMirroring.enabled) dx = -dx
    if (!keyboardUsed) {
      keyboardUsed = true
      // Pick up where the mouse was, so the keys start from what you were looking at.
      var hc = boardItem ? boardItem.hoverCell : null
      if (hc && Model.arrowAt(game, hc[0], hc[1]) >= 0) { placeCursor(hc); return }
      if (cursor && Model.arrowAt(game, cursor[0], cursor[1]) >= 0) { placeCursor(cursor); return }
    }
    placeCursor(Model.cursorMove(game, cursor && Model.arrowAt(game, cursor[0], cursor[1]) >= 0 ? cursor : (cursor ? Model.nearestCell(game, cursor) : null), dx, dy))
  }

  function activate() {
    if (phase === "won") { nextLevel(); return }
    if (phase === "lost") { restart(); return }
    if (!keyboardUsed) { keyboardUsed = true; return }
    pull(selected)
  }

  // ---------- saved progress

  Process {
    id: prepare
    command: ["mkdir", "-p", "--", root.stateDir]
    onExited: function(code) { if (code === 0) progressFile.path = root.stateDir + "/progress.json" }
  }

  FileView {
    id: progressFile
    path: ""
    atomicWrites: true
    printErrors: false
    onLoaded: { root.progress = Model.parseProgress(text()); root.progressLoaded = true; root.startLevel() }
    onLoadFailed: { root.progressLoaded = true; root.startLevel() }
  }

  function saveProgress() {
    if (progressFile.path !== "") progressFile.setText(Model.serialiseProgress(progress))
  }

  Component.onCompleted: prepare.running = true

  onOpenedChanged: {
    if (opened) {
      keyboardUsed = false
      if (progressLoaded && !game) startLevel()
    } else {
      hinted = -1
    }
  }

  // ---------- bar icon

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: "\u{F1840}" // md-arrow_projectile
    tooltipText: root.opened ? "" : root.fill(strings.t("tooltip"), [root.fmt(root.level)])
    onPressed: function(b) { root.toggle() }
  }

  // ---------- panel

  readonly property real side: Style.space(560)

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(root.side)
    contentHeight: panel.fittedContentHeight(root.side - panel.verticalContentInset)

    content: PanelKeyCatcher {
      id: keys
      anchors.fill: parent
      implicitHeight: root.side

      onMoveRequested: function(dx, dy) { root.move(dx, dy) }
      onActivateRequested: root.activate()
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }
      onTextKey: function(text, modifiers) {
        var t = String(text).toLowerCase()
        if (t === "?" || t === "/" || t === "f") root.showHint()
        else if (t === "r") root.restart()
        else if (t === "n" || t === "]") { if (root.level < root.progress.unlocked) root.nextLevel() }
        else if (t === "p" || t === "[") root.goTo(root.level - 1)
      }

      // ---------- header
      Item {
        id: header
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        height: Math.max(titleCol.implicitHeight, heartRow.implicitHeight)

        Column {
          id: titleCol
          anchors.left: parent.left
          anchors.verticalCenter: parent.verticalCenter
          spacing: Style.space(2)

          Row {
            spacing: Style.space(8)
            Text {
              anchors.verticalCenter: parent.verticalCenter
              textFormat: Text.PlainText
              text: root.fill(strings.t("level"), [root.fmt(root.level)])
              color: root.fg
              font.family: root.fontFamily
              font.pixelSize: Style.font.title
              font.bold: true
            }
            Rectangle {
              anchors.verticalCenter: parent.verticalCenter
              visible: root.game !== null && root.game.board.boss === true
              implicitWidth: bossText.implicitWidth + Style.space(12)
              implicitHeight: bossText.implicitHeight + Style.space(4)
              radius: height / 2
              color: Qt.rgba(root.accent.r, root.accent.g, root.accent.b, 0.14)
              border.width: 1
              border.color: Qt.rgba(root.accent.r, root.accent.g, root.accent.b, 0.4)
              Text {
                id: bossText
                anchors.centerIn: parent
                textFormat: Text.PlainText
                text: strings.t("boss")
                color: root.accent
                font.family: root.fontFamily
                font.pixelSize: Style.font.caption
                font.bold: true
              }
            }
          }
          Text {
            textFormat: Text.PlainText
            text: root.phase === "loading" ? strings.t("tying")
              : root.level <= 2 && root.phase === "playing" && root.remaining === root.total ? strings.t("intro")
              : root.fill(strings.tn("left", root.remaining), [root.fmt(root.remaining), root.fmt(root.total)])
            color: root.muted
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
          }
        }

        Hearts {
          id: heartRow
          anchors.right: parent.right
          anchors.verticalCenter: parent.verticalCenter
          count: 3
          full: root.hearts
          foreground: root.fg
          urgent: root.urgent
          fontFamily: root.fontFamily
        }
      }

      // How much of the knot is undone.
      Rectangle {
        id: track
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: header.bottom
        anchors.topMargin: Style.space(10)
        height: Math.max(2, Style.space(3))
        radius: height / 2
        color: Qt.rgba(root.fg.r, root.fg.g, root.fg.b, 0.1)
        Rectangle {
          anchors.left: parent.left
          anchors.top: parent.top
          anchors.bottom: parent.bottom
          radius: parent.radius
          color: root.accent
          width: root.total > 0 ? parent.width * (root.total - root.remaining) / root.total : 0
          Behavior on width { NumberAnimation { duration: Style.duration(220); easing.type: Easing.OutCubic } }
        }
      }

      // ---------- the board
      Board {
        id: board
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: track.bottom
        anchors.topMargin: Style.space(6)
        anchors.bottom: footer.top
        anchors.bottomMargin: Style.space(6)
        game: root.game
        revision: root.revision
        selected: root.selected
        cursorCell: root.cursor
        hinted: root.hinted
        showCursor: root.keyboardUsed && root.phase === "playing"
        interactive: root.phase === "playing"
        foreground: root.fg
        accent: root.accent
        urgent: root.urgent
        onPullRequested: function(id) { root.keyboardUsed = false; if (board.hoverCell) root.placeCursor(board.hoverCell); root.pull(id) }
        onMouseMoved: root.keyboardUsed = false
        Component.onCompleted: root.boardItem = board
        Component.onDestruction: if (root.boardItem === board) root.boardItem = null

        // Cleared or out of hearts: a card over the board.
        EndCard {
          anchors.centerIn: parent
          shown: root.phase === "won" || root.phase === "lost"
          won: root.phase === "won"
          title: root.phase === "won" ? root.fill(strings.t("won.title"), [root.fmt(root.level)]) : strings.t("lost.title")
          detail: root.phase === "won"
            ? (root.game && root.game.mistakes === 0 ? strings.t("won.perfect") : root.fill(strings.tn("won.hearts", root.hearts), [root.fmt(root.hearts)]))
            : strings.t("lost.detail")
          action: root.phase === "won" ? strings.t("won.action") : strings.t("lost.action")
          foreground: root.fg
          accent: root.accent
          urgent: root.urgent
          fontFamily: root.fontFamily
          onActivated: root.activate()
        }
      }

      // ---------- footer
      Text {
        id: footer
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        horizontalAlignment: Text.AlignHCenter
        textFormat: Text.PlainText
        elide: Text.ElideRight
        text: strings.t("keys")
        color: Qt.rgba(root.fg.r, root.fg.g, root.fg.b, 0.42)
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
      }
    }
  }
}
