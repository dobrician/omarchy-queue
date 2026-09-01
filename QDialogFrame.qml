// Q - the scrim and card every modal dialog sits in. A click on the scrim
// cancels; a click on the card does not. Content declared inside lands in the
// card's inset area, below `titleItem`.

import QtQuick
import qs.Commons
import qs.Ui as Ui

Item {
  id: frame

  property string title: ""
  property int cardHeight: Style.space(240)
  property color background: Color.menu.background
  property color foreground: Color.menu.text
  property string fontFamily: Style.font.family
  property int cornerRadius: Style.cornerRadius
  readonly property color scrim: Util.alpha(Color.background, 0.72)
  readonly property alias titleItem: dialogTitle
  default property alias content: body.data

  signal canceled()

  Rectangle {
    anchors.fill: parent
    color: frame.scrim

    MouseArea {
      anchors.fill: parent
      onClicked: frame.canceled()
    }

    Ui.BorderSurface {
      id: dialogCard
      width: Math.min(parent.width - Style.space(32), Style.space(420))
      height: Math.min(parent.height - Style.space(32), frame.cardHeight)
      anchors.centerIn: parent
      color: frame.background
      borderSpec: Border.surfaceSpec("popups", "border", Color.popups.border, Style.normalBorderWidth)
      padding: Style.space(20)
      radius: frame.cornerRadius

      MouseArea {
        anchors.fill: parent
        onClicked: {}
      }

      Item {
        id: body
        anchors.fill: parent
        anchors.topMargin: dialogCard.contentTopInset
        anchors.rightMargin: dialogCard.contentRightInset
        anchors.bottomMargin: dialogCard.contentBottomInset
        anchors.leftMargin: dialogCard.contentLeftInset

        Text {
          id: dialogTitle
          anchors.left: parent.left
          anchors.right: parent.right
          anchors.top: parent.top
          text: frame.title
          color: frame.foreground
          font.family: frame.fontFamily
          font.pixelSize: Style.font.title
          font.bold: true
        }
      }
    }
  }
}
