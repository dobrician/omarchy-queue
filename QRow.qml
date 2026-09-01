import QtQuick
import qs.Commons
import "QModel.js" as Model

Rectangle {
  id: row

  property string fontFamily: Style.font.family
  property color foreground: Color.foreground
  property color muted: Color.muted
  property color accent: Color.accent
  property color fill: Util.alpha(Color.foreground, 0.05)
  property color fillHover: Util.alpha(Color.foreground, 0.11)
  property bool compact: false
  property int listIndex: -1
  property int previewFrom: -1
  property int previewTo: -1
  property int previewCount: 0
  property real previewGap: 0
  property real previewSpacing: 0
  property var listView: null

  property string uid: ""
  property string ticketId: ""
  property string title: ""
  property string description: ""
  property string link: ""
  property string priority: "none"
  property string status: "ready"
  property string kind: "link"
  property string icon: ""

  readonly property string heading: Model.displayTitle({ ticketId: row.ticketId, title: row.title })
  readonly property string plainTitle: Model.stripTicketPrefix(row.title, row.ticketId)
  readonly property string classIcon: row.icon !== "" ? row.icon : (row.link !== "" ? "global" : "document-text")
  readonly property string fixedPriorityColor: Model.priorityColor(row.priority)
  readonly property color priorityColor: row.fixedPriorityColor !== "" ? row.fixedPriorityColor : row.muted
  readonly property real priorityOpacity: row.fixedPriorityColor !== "" ? 1 : 0.14
  readonly property bool isDone: row.status === "done"
  readonly property bool showActions: hover.hovered && !body.dragging
  readonly property bool actionHovered: doneGhost.hovered || trashGhost.hovered

  readonly property string actionHint: {
    if (row.buttonTip !== "")
      return row.buttonTip
    if (row.status === "pending")
      return "Processing this"
    if (row.status === "failed")
      return row.description
    return ""
  }

  readonly property string buttonTip: {
    if (doneGhost.hovered)
      return row.isDone ? "Mark as undone" : "Mark as done"
    if (trashGhost.hovered)
      return "Remove from Q"
    return ""
  }

  readonly property string itemTip: {
    var parts = [row.heading]
    if (row.description !== "")
      parts.push(row.description)
    if (row.link !== "")
      parts.push(row.link)
    return parts.join("\n")
  }

  signal openRequested()
  signal completeRequested()
  signal trashRequested()
  signal reorderRequested(int from, int to)
  signal tooltipShow(string text)
  signal tooltipHide()
  signal dragStarted()
  signal dragFinished()

  readonly property int itemPad: Style.spacing.xxl

  FontMetrics {
    id: titleMetrics
    font.family: row.fontFamily
    font.pixelSize: Style.font.bodySmall
    font.bold: true
  }
  FontMetrics {
    id: descMetrics
    font.family: row.fontFamily
    font.pixelSize: Style.font.caption
  }

  readonly property int titleLine: Math.ceil(titleMetrics.height)
  readonly property int descLine: Math.ceil(descMetrics.height)
  readonly property int descBlock: row.compact ? 0 : row.descLine * 2
  readonly property int cardHeight: row.itemPad * 2 + row.titleLine
                                    + (row.descBlock > 0 ? Style.spacing.xxs + row.descBlock : 0)
  readonly property real reorderStride: (row.compact ? row.width : row.height)
                                        + row.previewSpacing
  readonly property real reorderTranslation: {
    if (body.dragging)
      return body.axisOffset
    if (row.previewFrom < 0 || row.previewTo < 0)
      return 0
    var from = row.previewFrom
    var to = row.previewTo
    var finalIndex = row.listIndex
    var translation = 0
    if (to > from && row.listIndex > from && row.listIndex <= to) {
      finalIndex = row.listIndex - 1
      translation = -row.reorderStride
    } else if (to < from && row.listIndex >= to && row.listIndex < from) {
      finalIndex = row.listIndex + 1
      translation = row.reorderStride
    }
    if (to !== from && to < row.previewCount - 1 && finalIndex > to)
      translation += row.previewGap
    return translation
  }

  implicitHeight: row.cardHeight
  height: row.cardHeight
  clip: true
  transformOrigin: Item.Center
  scale: body.dragging ? 1.015 : 1

  radius: Style.cornerRadius
  color: hover.hovered || body.dragging ? row.fillHover : row.fill
  border.width: hover.hovered || body.dragging ? Math.max(1, Style.space(1)) : 0
  border.color: Util.alpha(row.accent, body.dragging ? 0.78 : 0.35)
  opacity: body.dragging ? 0.96 : (row.isDone ? 0.42 : 1)
  z: body.dragging ? 100 : (row.reorderTranslation !== 0 ? 2 : 0)
  layer.enabled: body.dragging
  layer.smooth: true

  Behavior on color { ColorAnimation { duration: 90 } }
  Behavior on opacity { NumberAnimation { duration: 120 } }
  Behavior on scale { NumberAnimation { duration: 100; easing.type: Easing.OutCubic } }

  transform: Translate {
    x: row.compact ? row.reorderTranslation : 0
    y: row.compact ? 0 : row.reorderTranslation

    Behavior on x {
      enabled: !body.dragging
      NumberAnimation { duration: 120; easing.type: Easing.OutCubic }
    }
    Behavior on y {
      enabled: !body.dragging
      NumberAnimation { duration: 120; easing.type: Easing.OutCubic }
    }
  }

  Rectangle {
    id: priorityBar
    anchors.left: parent.left
    anchors.top: parent.top
    anchors.bottom: parent.bottom
    width: Style.space(4)
    radius: width / 2
    color: row.priorityColor
    opacity: row.priorityOpacity
    visible: row.status !== "pending"
  }

  Rectangle {
    id: pendingBar
    visible: row.status === "pending"
    anchors.left: parent.left
    anchors.top: parent.top
    anchors.bottom: parent.bottom
    width: Style.space(4)
    radius: width / 2
    color: row.muted

    SequentialAnimation on opacity {
      running: pendingBar.visible
      loops: Animation.Infinite
      NumberAnimation { from: 0.22; to: 0.9; duration: 900; easing.type: Easing.InOutSine }
      NumberAnimation { from: 0.9; to: 0.22; duration: 900; easing.type: Easing.InOutSine }
    }
  }

  HoverHandler {
    id: hover
    onHoveredChanged: {
      if (hovered) {
        if (!row.actionHovered)
          lingerTimer.restart()
      } else {
        lingerTimer.stop()
        row.tooltipHide()
      }
    }
  }

  Timer {
    id: lingerTimer
    interval: 1000
    onTriggered: {
      if (hover.hovered && !row.actionHovered && !body.dragging)
        row.tooltipShow(row.itemTip)
    }
  }

  onActionHoveredChanged: {
    lingerTimer.stop()
    if (row.actionHovered)
      row.tooltipShow(row.buttonTip)
    else if (hover.hovered && !body.dragging) {
      row.tooltipHide()
      lingerTimer.restart()
    } else {
      row.tooltipHide()
    }
  }

  MouseArea {
    id: body
    anchors.fill: parent
    acceptedButtons: Qt.LeftButton | Qt.MiddleButton
    preventStealing: true
    hoverEnabled: true
    cursorShape: body.dragging ? Qt.ClosedHandCursor
                 : (row.link !== "" || row.kind === "text" ? Qt.PointingHandCursor : Qt.ArrowCursor)

    property point pressPoint: Qt.point(0, 0)
    property bool dragging: false
    property bool movedDuringPress: false
    property int pressIndex: 0
    property real axisOffset: 0

    function contentPoint(mouse) {
      if (!row.listView)
        return Qt.point(mouse.x, mouse.y)
      var mapped = mapToItem(row.listView, mouse.x, mouse.y)
      return Qt.point(mapped.x + row.listView.contentX,
                      mapped.y + row.listView.contentY)
    }

    function boundedAxisOffset(value) {
      if (!row.listView)
        return value
      var stride = Math.max(1, row.reorderStride)
      var minimum = -pressIndex * stride
      var maximum = (row.previewCount - 1 - pressIndex) * stride
      return Math.max(minimum, Math.min(maximum, value))
    }

    onPressed: mouse => {
      pressPoint = contentPoint(mouse)
      dragging = false
      movedDuringPress = false
      pressIndex = row.listIndex
      axisOffset = 0
    }

    onPositionChanged: mouse => {
      if (!pressed || mouse.buttons !== Qt.LeftButton)
        return
      var current = contentPoint(mouse)
      var dx = current.x - pressPoint.x
      var dy = current.y - pressPoint.y
      if (!dragging && Math.sqrt(dx * dx + dy * dy) < 10)
        return
      if (!dragging) {
        dragging = true
        if (row.listView)
          row.listView.beginReorder(pressIndex, row.compact ? row.width : row.height)
        row.dragStarted()
      }
      axisOffset = boundedAxisOffset(row.compact ? dx : dy)
      if (row.listView)
        row.listView.updateReorder(axisOffset)
      movedDuringPress = true
      lingerTimer.stop()
      row.tooltipHide()
    }

    onReleased: mouse => {
      if (!dragging)
        return
      var from = pressIndex
      var to = row.listView ? row.listView.finishReorder() : from
      axisOffset = 0
      dragging = false
      row.dragFinished()
      if (to >= 0 && to !== from)
        row.reorderRequested(from, to)
    }

    onCanceled: {
      if (!dragging)
        return
      if (row.listView)
        row.listView.cancelReorder()
      axisOffset = 0
      dragging = false
      row.dragFinished()
    }

    onClicked: mouse => {
      if (dragging || movedDuringPress)
        return
      if (mouse.button === Qt.MiddleButton)
        row.trashRequested()
      else if (row.link !== "" || row.kind === "text")
        row.openRequested()
    }
  }

  TypeIcon {
    id: typeMark
    z: 1
    x: actionCol.x
    width: actionCol.width
    height: actionCol.width
    anchors.verticalCenter: parent.verticalCenter
    icon: row.classIcon
    foreground: row.priorityColor
    opacity: (row.showActions || row.isDone) ? 0 : 1
    Behavior on opacity { NumberAnimation { duration: 90 } }
  }

  Column {
    id: actionCol
    x: Style.spacing.md + Style.space(4)
    anchors.top: textCol.top
    anchors.bottom: textCol.bottom
    width: Style.space(26)
    spacing: Style.spacing.xxs
    z: 3

    QIconButton {
      id: doneGhost
      embedTooltip: false
      width: parent.width
      height: Math.max(Style.space(22), (actionCol.height - actionCol.spacing) / 2)
      visible: row.showActions || row.isDone
      fontFamily: row.fontFamily
      foreground: row.foreground
      accent: row.accent
      muted: row.muted
      active: row.isDone
      icon: "✓"
      tooltip: row.isDone ? "Mark as undone" : "Mark as done"
      onClicked: row.completeRequested()
    }

    QIconButton {
      id: trashGhost
      embedTooltip: false
      width: parent.width
      height: Math.max(Style.space(22), (actionCol.height - actionCol.spacing) / 2)
      visible: row.showActions
      danger: true
      fontFamily: row.fontFamily
      foreground: row.foreground
      accent: row.accent
      muted: row.muted
      icon: "✕"
      tooltip: "Remove from Q"
      onClicked: row.trashRequested()
    }
  }

  Text {
    visible: row.link !== "" && row.showActions
    z: 2
    anchors.top: parent.top
    anchors.right: parent.right
    anchors.topMargin: Style.spacing.sm
    anchors.rightMargin: Style.spacing.sm
    text: "↗"
    textFormat: Text.PlainText
    font.family: row.fontFamily
    font.pixelSize: Style.font.caption
    color: row.accent
  }

  Column {
    id: textCol
    anchors.left: actionCol.right
    anchors.leftMargin: Style.spacing.sm
    anchors.right: parent.right
    anchors.rightMargin: row.itemPad
    anchors.verticalCenter: parent.verticalCenter
    spacing: Style.spacing.xxs

    Row {
      width: parent.width
      height: row.titleLine
      spacing: Style.spacing.sm

      Text {
        id: ticketLabel
        visible: row.ticketId !== ""
        text: row.ticketId
        textFormat: Text.PlainText
        color: row.accent
        font.family: row.fontFamily
        font.pixelSize: Style.font.bodySmall
        font.bold: true
      }

      Text {
        width: Math.max(0, parent.width - (ticketLabel.visible ? ticketLabel.implicitWidth + parent.spacing : 0))
        text: row.plainTitle
        textFormat: Text.PlainText
        elide: Text.ElideRight
        wrapMode: Text.NoWrap
        color: row.foreground
        font.family: row.fontFamily
        font.pixelSize: Style.font.bodySmall
        font.bold: true
      }
    }

    Text {
      width: parent.width
      height: row.descBlock
      visible: !row.compact
      text: row.description
      textFormat: Text.PlainText
      wrapMode: Text.Wrap
      maximumLineCount: 2
      elide: Text.ElideRight
      verticalAlignment: Text.AlignTop
      color: row.status === "failed" ? Color.urgent : row.muted
      font.family: row.fontFamily
      font.pixelSize: Style.font.caption
    }
  }
}
