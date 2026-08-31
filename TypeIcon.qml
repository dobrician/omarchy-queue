import QtQuick
import QtQuick.Effects
import qs.Commons

// Solar Line Duotone icons by 480 Design, CC BY 4.0. See NOTICE.
// Recolored to the theme like Omarchy tray glyphs.
Item {
  id: root

  property string icon: "global"
  property color foreground: Color.foreground
  property bool useFallback: false

  readonly property string requestedSlug: /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(root.icon)
                                          && root.icon.length <= 80
                                        ? root.icon : "global"
  readonly property string loadedSlug: root.useFallback ? "global" : root.requestedSlug
  readonly property url source: Qt.resolvedUrl("assets/solar/" + root.loadedSlug + ".svg")

  onIconChanged: root.useFallback = false

  Image {
    id: mark
    anchors.fill: parent
    fillMode: Image.PreserveAspectFit
    source: root.source
    visible: false
    layer.enabled: true
    sourceSize.width: Math.round(Math.min(width, height) * 2)
    sourceSize.height: Math.round(Math.min(width, height) * 2)
    onStatusChanged: {
      if (status === Image.Error && root.requestedSlug !== "global")
        root.useFallback = true
    }
  }

  MultiEffect {
    anchors.fill: mark
    source: mark
    // Solar SVG strokes are black. Lift them to white before applying the
    // theme color, while preserving each path's opacity.
    brightness: 1.0
    colorization: 1.0
    colorizationColor: root.foreground
  }
}
