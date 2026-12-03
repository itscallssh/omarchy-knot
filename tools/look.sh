#!/bin/bash
# Renders Knot's bar icon with its panel open in a headless compositor, plays
# a scripted plan against it, and saves a screenshot (or, with LOOK_DEMO=1, a
# directory of frames).
#   tools/look.sh <out.png|out-dir> [theme] [language]
# LOOK_PLAN is a space separated list of steps, one per LOOK_STEP ms:
#   level:N  open  hint  pull  blocked  solve:K  win  lose  move:DX,DY  hover:ID  idle
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
out=$(realpath -m "$1"); theme=${2:-tokyo-night}; lang=${3:-en}
: "${OMARCHY_PATH:?set OMARCHY_PATH to an Omarchy checkout}"
plan=${LOOK_PLAN:-"level:1 open idle idle"}
step_ms=${LOOK_STEP:-450}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/config" "$work/home/.local/state/omarchy/current" "$work/cfg/omarchy"
for item in "$OMARCHY_PATH"/shell/*; do
  [[ $(basename "$item") == shell.qml ]] || ln -s "$item" "$work/config/$(basename "$item")"
done
python3 "$here/tools/theme_shell.py" "$OMARCHY_PATH" "$OMARCHY_PATH/themes/$theme" "$work/home/.local/state/omarchy/current/theme"
echo "$lang" > "$work/cfg/omarchy/language"
plan_js=$(printf '%s' "$plan" | jq -R 'split(" ") | map(select(length > 0))')
cat > "$work/config/shell.qml" <<QML
//@ pragma IconTheme Papirus-Dark
import QtQuick
import Quickshell
import Quickshell.Wayland
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "file://$here/Model.mjs" as Model

ShellRoot {
  id: root
  property var widget: null
  property var plan: $plan_js
  property int at: -1
  PanelWindow {
    id: barWin
    anchors { top: true; left: true; right: true }
    implicitHeight: Style.bar.sizeHorizontal
    color: Commons.Color.bar && Commons.Color.bar.background ? Commons.Color.bar.background : Commons.Color.background
    PluginBarApi {
      id: api
      pluginId: "io.github.itscallssh.knot"
      moduleName: "io.github.itscallssh.knot"
      foreground: Commons.Color.foreground
      barForeground: Commons.Color.foreground
      background: Commons.Color.background
      urgent: Commons.Color.urgent
      fontFamily: Style.font.family
      barSize: Style.bar.sizeHorizontal
      _requestPopout: function(o) { api.activePopout = o }
      _releasePopout: function(o) { if (api.activePopout === o) api.activePopout = null }
    }
    Item { id: host; anchors.right: parent.right; anchors.rightMargin: 180; anchors.verticalCenter: parent.verticalCenter; height: Style.bar.sizeHorizontal; width: 60 }
  }
  function freeArrow(blocked) {
    var g = widget.game
    if (!g) return -1
    for (var i = 0; i < g.board.arrows.length; i++) {
      if (!g.alive[i]) continue
      var r = Model.pullResult(g.board.arrows[i], g.grid, g.board.w, g.board.h)
      if ((r.blocker >= 0) === blocked) return i
    }
    return -1
  }
  function farArrow() {
    var g = widget.game, best = -1, far = -1
    for (var i = 0; g && i < g.board.arrows.length; i++) {
      if (!g.alive[i]) continue
      var r = Model.pullResult(g.board.arrows[i], g.grid, g.board.w, g.board.h)
      if (r.blocker < 0 && r.travel + g.board.arrows[i].cells.length > far) { far = r.travel + g.board.arrows[i].cells.length; best = i }
    }
    return best
  }
  Timer {
    id: boot
    interval: 700; running: true
    onTriggered: {
      var c = Qt.createComponent("file://$here/BarWidget.qml")
      if (c.status !== Component.Ready) { console.log("LOOK_ERROR " + c.errorString()); Qt.quit(); return }
      root.widget = c.createObject(host, { bar: api, height: Style.bar.sizeHorizontal })
      if (!root.widget) { console.log("LOOK_ERROR " + c.errorString()); Qt.quit(); return }
      root.widget.anchors.right = host.right
      root.widget.anchors.verticalCenter = host.verticalCenter
      console.log("LOOK_READY")
      steps.start()
    }
  }
  Timer {
    id: steps
    interval: $step_ms; repeat: true
    onTriggered: {
      root.at++
      if (root.at >= root.plan.length) { console.log("LOOK_DONE"); stop(); quitTimer.start(); return }
      var s = root.plan[root.at], w = root.widget
      var parts = s.split(":"), arg = parts[1]
      if (parts[0] === "level") { var n = Number(arg); w.progress = { level: n, unlocked: Math.max(n, w.progress.unlocked), cleared: 0, perfect: 0 }; w.boards = ({}); w.phase = "loading"; w.game = null; w.request(n) }
      else if (s === "open") w.open()
      else if (s === "hint") w.showHint()
      else if (s === "pull") w.pull(root.freeArrow(false))
      else if (s === "pullfar") w.pull(root.farArrow())
      else if (s === "blocked") w.pull(root.freeArrow(true))
      else if (parts[0] === "solve") { for (var k = 0; k < Number(arg); k++) w.pull(root.freeArrow(false)) }
      else if (s === "win") { while (w.game && w.game.left > 0) w.pull(root.freeArrow(false)) }
      else if (s === "lose") { for (var j = 0; j < 3; j++) w.pull(root.freeArrow(true)) }
      else if (parts[0] === "move") { var d = arg.split(","); w.move(Number(d[0]), Number(d[1])) }
      else if (s === "enter") w.activate()
      else if (parts[0] === "hover") { var b = w.boardItem; b.hovered = Number(arg); b.lastX = 5; b.lastY = 5; w.keyboardUsed = false }
    }
  }
  Timer { id: quitTimer; interval: 300; onTriggered: Qt.quit() }
}
QML
log="$work/log"
XDG_CONFIG_HOME="$work/cfg" HOME="$work/home" OMARCHY_LANGUAGE_FILE="$work/cfg/omarchy/language" \
  quickshell -p "$work/config" > "$log" 2>&1 &
qpid=$!
for _ in $(seq 1 100); do grep -q "LOOK_READY\|LOOK_ERROR" "$log" && break; sleep 0.1; done
if [[ ${LOOK_DEMO:-0} == 1 ]]; then
  mkdir -p "$out"; i=0
  while kill -0 $qpid 2>/dev/null && ! grep -q LOOK_DONE "$log"; do grim -g "${LOOK_GEOM:-1100,20 620x600}" "$out/$(printf %04d $i).png" 2>/dev/null || true; i=$((i+1)); done
else
  while kill -0 $qpid 2>/dev/null && ! grep -q LOOK_DONE "$log"; do sleep 0.05; done
  grep -q LOOK_READY "$log" && grim "$out"
fi
wait $qpid || true
[[ -n ${LOOK_LOG:-} ]] && cp "$log" "$LOOK_LOG"
grep -E "LOOK_ERROR|WARN|ERROR|TypeError|ReferenceError|qrc|\.qml:" "$log" | grep -v "Bar.qml\|fontconfig" | sort -u | head -40 || true
echo "saved $out"
