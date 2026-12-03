import QtQuick
import qs.Commons
import qs.Commons as Commons

// The card over a board that is cleared, or out of hearts.
Rectangle {
  id: root

  property bool shown: false
  property bool won: true
  property string title: ""
  property string detail: ""
  property string action: ""
  property color foreground: "white"
  property color accent: "blue"
  property color urgent: "red"
  property string fontFamily: ""

  signal activated()

  visible: opacity > 0
  opacity: shown ? 1 : 0
  scale: shown ? 1 : 0.96
  Behavior on opacity { NumberAnimation { duration: Style.duration(root.shown ? 180 : 120); easing.type: Easing.OutCubic } }
  Behavior on scale { NumberAnimation { duration: Style.duration(180); easing.type: Easing.Bezier; easing.bezierCurve: Style.easeOut } }

  width: Math.max(Style.space(260), column.implicitWidth + Style.space(48))
  height: column.implicitHeight + Style.space(36)
  radius: Style.space(12)
  color: Commons.Color.popups.background
  border.width: 1
  border.color: Qt.rgba((won ? accent : urgent).r, (won ? accent : urgent).g, (won ? accent : urgent).b, 0.55)

  MouseArea { anchors.fill: parent; enabled: root.shown; onClicked: root.activated() }

  Column {
    id: column
    anchors.centerIn: parent
    spacing: Style.space(6)

    Text {
      anchors.horizontalCenter: parent.horizontalCenter
      textFormat: Text.PlainText
      text: root.title
      color: root.foreground
      font.family: root.fontFamily
      font.pixelSize: Style.font.heading
      font.bold: true
    }
    Text {
      anchors.horizontalCenter: parent.horizontalCenter
      textFormat: Text.PlainText
      text: root.detail
      color: Qt.rgba(root.foreground.r, root.foreground.g, root.foreground.b, 0.65)
      font.family: root.fontFamily
      font.pixelSize: Style.font.body
    }
    Item { width: 1; height: Style.space(4) }
    Text {
      anchors.horizontalCenter: parent.horizontalCenter
      textFormat: Text.PlainText
      text: root.action
      color: root.won ? root.accent : root.urgent
      font.family: root.fontFamily
      font.pixelSize: Style.font.bodySmall
      font.bold: true
    }
  }
}
