sub onRequest()
    request = m.top.request
    m.lastRequestId = requestId(request)
    m.wantsUiResolution = false
    ' Requests are small (the JS side caps them at 16 KB), so parsing here is cheap.
    parsed = ParseJson(request)
    if type(parsed) = "roAssociativeArray"
        m.wantsUiResolution = parsed.uiResolution = true
        if GetInterface(parsed.type, "ifString") <> invalid and parsed.type = "dispose" then m.disposing = true
    end if
    watchSceneExit()
    if m.disposing = true and m.task = invalid then return
    if m.task = invalid
        startTask(request)
    else
        m.task.command = request
    end if
end sub

' The Scene sets "exiting" when the channel is closing. The JavaScript cleanup may
' not get to run by then, so ask the task to stop on that signal instead.
sub watchSceneExit()
    if m.watchingExit = true then return
    scene = m.top.getScene()
    if scene = invalid or not scene.hasField("exiting") then return
    m.watchingExit = true
    scene.observeFieldScoped("exiting", "onSceneExiting")
end sub

sub onSceneExiting(event as object)
    if event.getData() <> true then return
    m.disposing = true
    if m.task = invalid then return
    m.task.command = FormatJson({ type: "dispose", id: 0 })
end sub

sub startTask(command as string)
    if m.disposing = true then return
    m.task = CreateObject("roSGNode", "RNRDeviceFactsTask")
    m.task.observeField("reply", "onReply")
    m.task.observeField("event", "onEvent")
    m.task.observeField("state", "onTaskState")
    m.task.command = command
    m.task.control = "RUN"
end sub

sub onReply()
    reply = m.task.reply
    if m.wantsUiResolution = true
        ' The Task knows the device UI size. The Scene alone knows which
        ' coordinate system the manifest selected for this channel.
        scene = m.top.getScene()
        if scene <> invalid and scene.hasField("currentDesignResolution")
            packet = ParseJson(reply)
            if type(packet) = "roAssociativeArray" and type(packet.facts) = "roAssociativeArray"
                packet.facts["designResolution"] = scene.currentDesignResolution
                reply = FormatJson(packet)
            end if
        end if
    end if
    m.top.reply = reply
end sub

sub onEvent()
    m.top.event = m.task.event
end sub

' The task answers every request itself, but some failures cannot be caught in
' BrightScript. If the task stops unexpectedly, answer the request it was
' working on so the caller does not wait for its timeout, and restart it (at
' most three times) so system and memory events keep arriving.
sub onTaskState()
    if m.task = invalid then return
    state = m.task.state
    if state <> "stop" and state <> "done" then return
    m.task.unobserveField("reply")
    m.task.unobserveField("event")
    m.task.unobserveField("state")
    m.task = invalid
    if m.disposing = true then return
    if m.lastRequestId <> invalid then m.top.reply = FormatJson({ id: m.lastRequestId, error: "Device facts task stopped" })
    m.lastRequestId = invalid
    if m.restarts = invalid then m.restarts = 0
    if m.restarts >= 3 then return
    m.restarts = m.restarts + 1
    startTask("")
end sub

' The JS side writes id as the last key; only the tail of a request is searched.
function requestId(command as string) as dynamic
    match = CreateObject("roRegex", """id"":([0-9]{1,15})\}$", "").match(Right(command, 32))
    if match.count() = 2 then return ParseJson(match[1])
    return invalid
end function
