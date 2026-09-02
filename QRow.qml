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
  property bool safeModeLimited: false
  property bool approvalRequired: false
  property string approvalAgent: ""
  property string approvalAction: ""
  property string approvalReason: ""
  property string approvalDetail: ""

  readonly property string heading: Model.displayTitle({ ticketId: row.ticketId, title: row.title })
  readonly property string plainTitle: Model.stripTicketPrefix(row.title, row.ticketId)
  readonly property string classIcon: row.icon !== "" ? row.icon : (row.link !== "" ? "global" : "document-text")
  readonly property string fixedPriorityColor: Model.priorityColor(row.priority)
  readonly property color priorityColor: row.fixedPriorityColor !== "" ? row.fixedPriorityColor : row.muted
  readonly property real priorityOpacity: row.fixedPriorityColor !== "" ? 1 : 0.14
  readonly property bool isDone: row.status === "done"
  readonly property bool isApproval: row.status === "approval" && row.approvalRequired
  readonly property color approvalHighlight: "#e8913a"
  readonly property color approvalAccept: "#2f9e44"
  readonly property color approvalReject: "#e3342f"
  readonly property color safeModeWarning: "#d6a85f"
  readonly property bool showActions: row.isApproval || (hover.hovered && !body.dragging)
  readonly property bool actionHovered: approveGhost.hovered || denyGhost.hovered
                                         || doneGhost.hovered || trashGhost.hovered
  readonly property string approvalTip: "Allow this action once"

  function richText(value) {
    return String(value || "").replace(/&/g, "&amp;")
                                 .replace(/</g, "&lt;")
                                 .replace(/>/g, "&gt;")
                                 .replace(/\"/g, "&quot;")
  }

  function splitDescriptionLine(value, availableWidth) {
    var text = String(value || "").trim()
    var width = Math.max(1, availableWidth)
    if (text === "" || descMetrics.advanceWidth(text) <= width)
      return [text, ""]
    var low = 1
    var high = text.length
    while (low < high) {
      var middle = Math.ceil((low + high) / 2)
      if (descMetrics.advanceWidth(text.slice(0, middle)) <= width)
        low = middle
      else
        high = middle - 1
    }
    var cut = low
    var space = text.lastIndexOf(" ", cut)
    if (space > 0)
      cut = space
    return [text.slice(0, cut).trim(), text.slice(cut).trim()]
  }

  function descriptionMarkup(availableWidth) {
    var label = row.safeModeLimited && !row.isApproval ? "Limited" : ""
    var plain = (label !== "" ? label + " " : "") + row.description
    var lines = row.splitDescriptionLine(plain, availableWidth)
    var first = lines[0]
    var second = lines[1]
    if (second !== "")
      second = descMetrics.elidedText(second, Text.ElideRight, Math.max(1, availableWidth))
    var firstMarkup = row.richText(first)
    if (label !== "" && first.indexOf(label) === 0) {
      var rest = first.slice(label.length).trim()
      firstMarkup = '<font color="' + String(row.safeModeWarning)
                    + '">' + label + '</font>'
                    + (rest !== "" ? " " + row.richText(rest) : "")
    }
    return firstMarkup + (second !== "" ? "<br>" + row.richText(second) : "")
  }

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
    if (approveGhost.hovered)
      return row.approvalTip
    if (denyGhost.hovered)
      return "Deny this action"
    if (doneGhost.hovered)
      return row.isDone ? "Mark as undone" : "Mark as done"
    if (trashGhost.hovered)
      return "Remove from Q"
    return ""
  }

  readonly property string itemTip: {
    var parts = [row.heading]
    if (row.isApproval && row.approvalAction !== "")
      parts.push(row.approvalAction)
    if (row.isApproval && row.approvalReason !== "")
      parts.push(row.approvalReason)
    if (row.isApproval && row.approvalDetail !== "")
      parts.push(row.approvalDetail)
    if (!row.isApproval && row.safeModeLimited)
      parts.push("This result is limited")
    if (!row.isApproval && row.description !== "")
      parts.push(row.description)
    if (row.link !== "")
      parts.push(row.link)
    return parts.join("\n")
  }

  signal openRequested()
  signal completeRequested()
  signal trashRequested()
  signal approvalGranted()
  signal approvalDenied()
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
  color: row.isApproval
         ? Util.alpha(row.approvalHighlight, hover.hovered ? 0.20 : 0.13)
         : (hover.hovered || body.dragging ? row.fillHover : row.fill)
  border.width: row.isApproval || hover.hovered || body.dragging ? Math.max(1, Style.space(1)) : 0
  border.color: Util.alpha(row.isApproval ? row.approvalHighlight : row.accent,
                           row.isApproval || body.dragging ? 0.78 : 0.35)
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
    color: row.isApproval ? row.approvalHighlight : row.priorityColor
    opacity: row.isApproval ? 1 : row.priorityOpacity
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
      id: approveGhost
      embedTooltip: false
      width: parent.width
      height: Math.max(Style.space(22), (actionCol.height - actionCol.spacing) / 2)
      visible: row.isApproval
      fontFamily: row.fontFamily
      foreground: row.foreground
      accent: row.accent
      muted: row.muted
      filled: true
      fillColor: row.approvalAccept
      icon: "✓"
      tooltip: row.approvalTip
      onClicked: row.approvalGranted()
    }

    QIconButton {
      id: denyGhost
      embedTooltip: false
      width: parent.width
      height: Math.max(Style.space(22), (actionCol.height - actionCol.spacing) / 2)
      visible: row.isApproval
      fontFamily: row.fontFamily
      foreground: row.foreground
      accent: row.accent
      muted: row.muted
      danger: true
      filled: true
      fillColor: row.approvalReject
      icon: "✕"
      tooltip: "Keep the safe-mode result"
      onClicked: row.approvalDenied()
    }

    QIconButton {
      id: doneGhost
      embedTooltip: false
      width: parent.width
      height: Math.max(Style.space(22), (actionCol.height - actionCol.spacing) / 2)
      visible: !row.isApproval && (row.showActions || row.isDone)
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
      visible: !row.isApproval && row.showActions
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
    color: row.isApproval ? row.approvalHighlight : row.accent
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
        color: row.isApproval ? row.approvalHighlight : row.accent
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
      text: row.descriptionMarkup(width)
      textFormat: Text.StyledText
      wrapMode: Text.NoWrap
      verticalAlignment: Text.AlignTop
      color: row.status === "failed" ? Color.urgent
             : (row.isApproval ? row.approvalHighlight : row.muted)
      font.family: row.fontFamily
      font.pixelSize: Style.font.caption
    }
  }
}
