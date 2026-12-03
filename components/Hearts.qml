import QtQuick
import qs.Commons

// The hearts left on this board. One breaks, shrinking away, on each
// blocked pull.
Row {
  id: root

  property int count: 3
  property int full: 3
  property color foreground: "white"
  property color urgent: "red"
  property string fontFamily: ""

  spacing: Style.space(4)

  Repeater {
    model: root.count
    delegate: Item {
      id: slot
      required property int index
      readonly property bool kept: index < root.full
      implicitWidth: glyph.implicitWidth
      implicitHeight: glyph.implicitHeight

      Text {
        id: glyph
        anchors.centerIn: parent
        textFormat: Text.PlainText
        // md-heart, md-heart_outline
        text: slot.kept ? "\u{F02D1}" : "\u{F02D5}"
        color: slot.kept ? root.urgent : Qt.rgba(root.foreground.r, root.foreground.g, root.foreground.b, 0.3)
        font.family: root.fontFamily
        font.pixelSize: Style.font.heading
        scale: 1
      }

      onKeptChanged: if (!kept) breakAnim.restart()

      SequentialAnimation {
        id: breakAnim
        NumberAnimation { target: glyph; property: "scale"; to: 1.3; duration: Style.duration(90); easing.type: Easing.OutCubic }
        NumberAnimation { target: glyph; property: "scale"; to: 1; duration: Style.duration(180); easing.type: Easing.OutCubic }
      }
    }
  }
}
