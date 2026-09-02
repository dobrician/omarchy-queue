// Q - a small glyph button, with a tooltip drawn inside the panel.
//
// The tooltip is a plain Rectangle in the panel's own scene, not a popup: a
// second layer-shell surface would be one more thing to manage while a drag is
// in flight, and a drag arriving over a stray surface is how drag-in breaks.
// It defaults to the left edge because every button here sits against the
// right side of a narrow card, where anything to the right is off screen.
//
// The tooltip names the action; the panel footer says what it means. "Remove"
// and "takes it off the shelf, the file stays put" are both worth saying, and
// neither fits comfortably in the other's space.

import QtQuick
import qs.Commons

Rectangle {
  id: button

  property string icon: ""
  property string iconSlug: ""
  property string tooltip: ""
  // "left" | "right" | "top" | "bottom"
  property string tooltipEdge: "left"
  // Which end of the tooltip lines up with the button, for the top/bottom
  // edges. "center" reads best in open space; "right" is what keeps a tooltip
  // on a button already up against the right end of a strip from hanging off
  // the card.
  property string tooltipAlign: "center"
  property string fontFamily: Style.font.family
  property color foreground: Color.foreground
  property color accent: Color.accent
  property color muted: Color.muted
  property real svgSize: Style.space(18)
  property bool active: false
  property bool activeBackground: true
  property bool danger: false
  property bool filled: false
  property color fillColor: button.danger ? Color.urgent : button.accent
  property color fillForeground: "#ffffff"
  // When false the parent draws a popup outside the panel; we still expose
  // `tooltip` and `hovered` so it can.
  property bool embedTooltip: true

  readonly property bool hovered: hover.hovered
  readonly property color iconColor: {
    if (button.filled) return button.fillForeground
    if (hover.hovered) return button.danger ? Color.urgent : button.accent
    if (button.active) return button.accent
    return button.muted
  }

  signal clicked()

  implicitWidth: Style.space(26)
  implicitHeight: Style.space(26)
  z: hover.hovered ? 100 : 0
  radius: Style.cornerRadius
  color: button.filled
         ? Util.alpha(button.fillColor, hover.hovered ? 1 : 0.82)
         : (hover.hovered ? Util.alpha(button.danger ? Color.urgent : button.accent, 0.16)
                          : (button.active && button.activeBackground
                             ? Util.alpha(button.accent, 0.12)
                             : "transparent"))

  Behavior on color { ColorAnimation { duration: 90 } }

  Text {
    anchors.centerIn: parent
    visible: button.iconSlug === ""
    text: button.icon
    textFormat: Text.PlainText
    font.family: button.fontFamily
    font.pixelSize: Style.font.icon
    color: button.iconColor

    Behavior on color { ColorAnimation { duration: 90 } }
  }

  TypeIcon {
    anchors.centerIn: parent
    visible: button.iconSlug !== ""
    width: button.svgSize
    height: width
    icon: button.iconSlug
    foreground: button.iconColor
  }

  HoverHandler {
    id: hover
    cursorShape: Qt.PointingHandCursor
  }

  TapHandler {
    acceptedButtons: Qt.LeftButton
    onTapped: button.clicked()
  }

  Rectangle {
    id: tip

    // Positioned with x/y, not anchors. `tooltipEdge` is usually a binding
    // that flips after the button is built, and an anchor whose conditional
    // binding re-evaluates to `undefined` does not reliably clear -- the
    // stale verticalCenter wins and the tooltip lands on top of the button it
    // was meant to sit above, silently and with nothing in the log.
    readonly property int offset: Style.spacing.xs

    visible: button.embedTooltip && hover.hovered && button.tooltip !== ""
    // Above the neighbouring button, whichever way it opens.
    z: 100

    x: {
      if (button.tooltipEdge === "left") return -width - tip.offset
      if (button.tooltipEdge === "right") return button.width + tip.offset
      if (button.tooltipAlign === "right") return button.width - width
      if (button.tooltipAlign === "left") return 0
      return (button.width - width) / 2
    }
    y: {
      if (button.tooltipEdge === "top") return -height - tip.offset
      if (button.tooltipEdge === "bottom") return button.height + tip.offset
      return (button.height - height) / 2
    }

    width: tipText.implicitWidth + Style.spacing.lg * 2
    height: tipText.implicitHeight + Style.spacing.xs * 2
    radius: Style.cornerRadius
    color: Color.tooltip.background
    border.width: Math.max(1, Style.space(1))
    border.color: Util.alpha(Color.tooltip.border, 0.5)

    Text {
      id: tipText
      anchors.centerIn: parent
      text: button.tooltip
      color: Color.tooltip.text
      font.family: button.fontFamily
      font.pixelSize: Style.font.caption
    }
  }
}
