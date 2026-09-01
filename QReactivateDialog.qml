import QtQuick
import qs.Commons
import qs.Ui as Ui

FocusScope {
  id: root

  property bool opened: false
  property string taskTitle: ""
  property color background: Color.menu.background
  property color foreground: Color.menu.text
  property color accent: Color.accent
  property string fontFamily: Style.font.family
  property int cornerRadius: Style.cornerRadius

  signal canceled()
  signal accepted()

  visible: opened
  focus: opened

  onOpenedChanged: {
    if (opened)
      Qt.callLater(function() {
        if (root.opened)
          reactivateButton.forceActiveFocus()
      })
  }

  Keys.onEscapePressed: root.canceled()

  QDialogFrame {
    id: frame
    anchors.fill: parent
    title: "Reactivate task?"
    cardHeight: Style.space(240)
    background: root.background
    foreground: root.foreground
    fontFamily: root.fontFamily
    cornerRadius: root.cornerRadius
    onCanceled: root.canceled()

    Text {
      id: taskName
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.top: frame.titleItem.bottom
      anchors.topMargin: Style.spacing.xl
      text: root.taskTitle
      textFormat: Text.PlainText
      wrapMode: Text.Wrap
      maximumLineCount: 2
      elide: Text.ElideRight
      color: root.accent
      font.family: root.fontFamily
      font.pixelSize: Style.font.body
      font.bold: true
    }

    Text {
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.top: taskName.bottom
      anchors.topMargin: Style.spacing.md
      text: "This task is done. Reactivating it moves it to the top of the active queue."
      textFormat: Text.PlainText
      wrapMode: Text.Wrap
      color: Util.alpha(root.foreground, 0.78)
      font.family: root.fontFamily
      font.pixelSize: Style.font.bodySmall
    }

    Row {
      anchors.right: parent.right
      anchors.bottom: parent.bottom
      spacing: Style.spacing.sm

      Ui.Button {
        width: Style.space(108)
        text: "Keep done"
        foreground: root.foreground
        accent: root.accent
        bordered: true
        focusable: true
        onClicked: root.canceled()
      }

      Ui.Button {
        id: reactivateButton
        width: Style.space(116)
        text: "Reactivate"
        foreground: root.foreground
        accent: root.accent
        bordered: true
        selected: true
        focusable: true
        onClicked: root.accepted()
      }
    }
  }
}
