' The lab's resting channel: plain SceneGraph, no SDK, no React and no instant
' resume, so it starts in a fraction of a second and Home or Back always close it.
sub Main()
  screen = CreateObject("roSGScreen")
  port = CreateObject("roMessagePort")
  screen.SetMessagePort(port)
  scene = screen.CreateScene("LabIdleScene")
  screen.Show()
  ' A Scene receives keys only with focus; then Back at the root closes the channel.
  scene.SetFocus(true)
  scene.signalBeacon("AppLaunchComplete")
  while true
    message = Wait(0, port)
    if type(message) = "roSGScreenEvent" and message.IsScreenClosed() then return
  end while
end sub
