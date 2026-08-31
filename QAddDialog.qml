import QtQuick
import QtQuick.Controls as Controls
import qs.Commons
import qs.Ui as Ui
import "QModel.js" as Model

FocusScope {
  id: root

  property bool opened: false
  property color background: Color.menu.background
  property color foreground: Color.menu.text
  property color accent: Color.accent
  property string fontFamily: Style.font.family
  property int cornerRadius: Style.cornerRadius
  property bool editing: false
  property string initialTitle: ""
  property string initialDescription: ""
  property string initialPriority: "none"
  property int priorityIndex: 0
  readonly property var priorityValues: ["none", "low", "medium", "high"]
  readonly property string priority: priorityValues[Math.max(0, Math.min(priorityValues.length - 1, priorityIndex))]
  readonly property string fixedPriorityColor: Model.priorityColor(priority)
  readonly property color priorityColor: fixedPriorityColor !== "" ? fixedPriorityColor : Util.alpha(root.foreground, 0.36)

  signal canceled()
  signal submitted(string title, string description, string priority)

  function accept() {
    var title = String(titleField.text).trim()
    if (!title) {
      titleMissing = true
      titleField.forceActiveFocus()
      return
    }
    root.submitted(title, String(descriptionField.text).trim(), root.priority)
  }

  function reset() {
    titleMissing = false
    titleField.text = root.initialTitle
    descriptionField.text = root.initialDescription
    var index = priorityValues.indexOf(root.initialPriority)
    priorityIndex = index < 0 ? 0 : index
  }

  property bool titleMissing: false

  visible: opened
  focus: opened

  onOpenedChanged: {
    if (!opened)
      return
    reset()
    Qt.callLater(function() {
      if (root.opened)
        titleField.forceActiveFocus()
    })
  }

  Keys.onEscapePressed: root.canceled()
  Keys.onPressed: function(event) {
    if ((event.key === Qt.Key_Return || event.key === Qt.Key_Enter)
        && (event.modifiers & Qt.ControlModifier)) {
      root.accept()
      event.accepted = true
    }
  }

  QDialogFrame {
    id: frame
    anchors.fill: parent
    title: root.editing ? "Edit task" : "Add task"
    cardHeight: Style.space(420)
    background: root.background
    foreground: root.foreground
    fontFamily: root.fontFamily
    cornerRadius: root.cornerRadius
    onCanceled: root.canceled()

    Text {
      id: titleLabel
      anchors.left: parent.left
      anchors.top: frame.titleItem.bottom
      anchors.topMargin: Style.spacing.xl
      text: "Title"
      color: root.foreground
      font.family: root.fontFamily
      font.pixelSize: Style.font.caption
    }

    Ui.TextField {
      id: titleField
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.top: titleLabel.bottom
      anchors.topMargin: Style.spacing.xs
      foreground: root.foreground
      accent: root.accent
      font.family: root.fontFamily
      maximumLength: 70
      placeholderText: root.titleMissing ? "A title is required" : "What needs doing?"
      onTextChanged: if (String(text).trim()) root.titleMissing = false
      Keys.onReturnPressed: descriptionField.forceActiveFocus()
    }

    Text {
      id: descriptionLabel
      anchors.left: parent.left
      anchors.top: titleField.bottom
      anchors.topMargin: Style.spacing.lg
      text: "Description"
      color: root.foreground
      font.family: root.fontFamily
      font.pixelSize: Style.font.caption
    }

    Controls.TextArea {
      id: descriptionField
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.top: descriptionLabel.bottom
      anchors.topMargin: Style.spacing.xs
      height: Style.space(104)
      wrapMode: TextEdit.Wrap
      color: root.foreground
      selectionColor: Style.selectionFillFor(root.foreground, root.accent)
      selectedTextColor: root.foreground
      placeholderText: "Add context or the next step"
      placeholderTextColor: Qt.darker(root.foreground, 1.6)
      font.family: root.fontFamily
      font.pixelSize: Style.font.body
      onTextChanged: {
        if (text.length > 200)
          text = text.slice(0, 200)
      }
      leftPadding: Style.spacing.controlPaddingX + Border.left(descriptionBorder.fieldBorderSpec)
      rightPadding: Style.spacing.controlPaddingX + Border.right(descriptionBorder.fieldBorderSpec)
      topPadding: Style.spacing.inputPaddingY + Border.top(descriptionBorder.fieldBorderSpec)
      bottomPadding: Style.spacing.inputPaddingY + Border.bottom(descriptionBorder.fieldBorderSpec)

      background: Ui.BorderSurface {
        id: descriptionBorder
        readonly property var fieldBorderSpec: Border.controlSpec(
          descriptionField.activeFocus ? "focus" : (descriptionHover.hovered ? "hover-cursor" : "normal"),
          root.foreground,
          root.accent)
        color: Style.controlFill(descriptionField.activeFocus, descriptionHover.hovered, root.foreground, root.accent)
        borderSpec: descriptionBorder.fieldBorderSpec
        radius: Style.cornerRadius
      }

      HoverHandler {
        id: descriptionHover
        cursorShape: Qt.IBeamCursor
      }

    }

    Text {
      id: priorityLabel
      anchors.left: parent.left
      anchors.top: descriptionField.bottom
      anchors.topMargin: Style.spacing.lg
      text: "Priority"
      color: root.foreground
      font.family: root.fontFamily
      font.pixelSize: Style.font.caption
    }

    Ui.PanelSlider {
      id: prioritySlider
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.top: priorityLabel.bottom
      anchors.topMargin: Style.spacing.xs
      activeFocusOnTab: true
      minimum: 0
      maximum: 3
      step: 1
      integer: true
      tickCount: 4
      value: root.priorityIndex
      trackColor: Util.alpha(root.foreground, 0.14)
      fillColor: root.priorityColor
      knobColor: root.priorityColor
      tickColor: root.background
      onMoved: function(value) { root.priorityIndex = Math.round(value) }
      onReleased: function(value) { root.priorityIndex = Math.round(value) }

      Keys.onPressed: function(event) {
        var next = root.priorityIndex
        if (event.key === Qt.Key_Left || event.key === Qt.Key_Down)
          next--
        else if (event.key === Qt.Key_Right || event.key === Qt.Key_Up)
          next++
        else if (event.key === Qt.Key_Home)
          next = 0
        else if (event.key === Qt.Key_End)
          next = 3
        else
          return
        root.priorityIndex = Math.max(0, Math.min(3, next))
        event.accepted = true
      }
    }

    Row {
      id: priorityLabels
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.top: prioritySlider.bottom
      spacing: 0

      Repeater {
        model: ["None", "Low", "Medium", "High"]

        delegate: Item {
          required property string modelData
          required property int index
          width: priorityLabels.width / 4
          height: priorityText.implicitHeight

          Text {
            id: priorityText
            anchors.horizontalCenter: parent.horizontalCenter
            text: modelData
            color: index === root.priorityIndex ? root.priorityColor : Util.alpha(root.foreground, 0.58)
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
            font.bold: index === root.priorityIndex
          }

          MouseArea {
            anchors.fill: parent
            cursorShape: Qt.PointingHandCursor
            onClicked: root.priorityIndex = index
          }
        }
      }
    }

    Text {
      anchors.left: parent.left
      anchors.bottom: buttonRow.top
      anchors.bottomMargin: Style.spacing.md
      text: root.editing ? "Ctrl+Enter to save" : "Ctrl+Enter to add"
      color: Util.alpha(root.foreground, 0.62)
      font.family: root.fontFamily
      font.pixelSize: Style.font.caption
    }

    Row {
      id: buttonRow
      anchors.right: parent.right
      anchors.bottom: parent.bottom
      spacing: Style.spacing.sm

      Ui.Button {
        width: Style.space(96)
        text: "Cancel"
        foreground: root.foreground
        accent: root.accent
        bordered: true
        focusable: true
        onClicked: root.canceled()
      }

      Ui.Button {
        width: Style.space(110)
        text: root.editing ? "Save changes" : "Add task"
        foreground: root.foreground
        accent: root.accent
        bordered: true
        selected: true
        focusable: true
        onClicked: root.accept()
      }
    }
  }
}
