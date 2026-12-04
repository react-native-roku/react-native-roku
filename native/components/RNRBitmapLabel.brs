sub init()
  m.fallback = m.top.findNode("fallback")
end sub

' Keep the native Label visible through both rasterization and Poster decode.
' The box and its focus identity stay on the same component for its lifetime.
sub setBitmap()
  if m.poster <> invalid
    m.poster.unobserveField("loadStatus")
    m.top.removeChild(m.poster)
    m.poster = invalid
  end if
  m.fallback.visible = true
  image = m.top.rnrBitmap
  if image = invalid or image.uri = invalid or image.uri = "" then return
  m.poster = m.top.createChild("Poster")
  m.poster.visible = false
  m.poster.loadDisplayMode = "scaleToFill"
  m.poster.translation = [image.x, image.y]
  m.poster.width = image.width
  m.poster.height = image.height
  m.poster.observeField("loadStatus", "bitmapStatus")
  m.poster.uri = image.uri
end sub

sub bitmapStatus(event as Object)
  if m.poster = invalid then return
  if not m.poster.isSameNode(event.getRoSGNode()) then return
  status = m.poster.loadStatus
  m.fallback.visible = status <> "ready"
  m.poster.visible = status = "ready"
  m.top.loadStatus = status
end sub
