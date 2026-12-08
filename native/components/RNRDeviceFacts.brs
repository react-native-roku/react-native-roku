sub onRequest()
    request = m.top.request
    m.lastRequestId = requestId(request)
    ' Classify only the small disposal and startup UI probes on the render thread.
    if request.Len() <= 128
        parsed = ParseJson(request)
        if type(parsed) = "roAssociativeArray"
            if parsed.uiResolution = true then m.uiResolutionRequestId = m.lastRequestId
            if GetInterface(parsed.type, "ifString") <> invalid and parsed.type = "dispose" then m.disposing = true
        end if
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
    if m.task = invalid
        if m.lastRequestId <> invalid then m.top.reply = FormatJson({ id: m.lastRequestId, error: "Device facts task is unavailable" })
        m.lastRequestId = invalid
        return
    end if
    if not observeDeviceFactsTask(m.task)
        failedTask = m.task
        m.task = invalid
        request = m.lastRequestId
        m.lastRequestId = invalid
        releaseDeviceFactsObservers(failedTask)
        if request <> invalid
            m.top.reply = FormatJson({ id: request, error: "Device facts task observers are unavailable" })
        else if m.warnedObservers <> true
            m.warnedObservers = true
            print "react-native-roku: device facts task observers are unavailable"
        end if
        return
    end if
    m.task.command = command
    m.task.control = "RUN"
end sub

function observeDeviceFactsTask(task as object) as boolean
    try
        if not task.observeField("reply", "onReply") then return false
        if not task.observeField("event", "onEvent") then return false
        if not task.observeField("state", "onTaskState") then return false
    catch failure
        return false
    end try
    return true
end function

sub releaseDeviceFactsObservers(task as object)
    for each field in ["reply", "event", "state"]
        try
            task.unobserveField(field)
        catch failure
            ' Continue cleanup of the retired task's other observers.
        end try
    end for
end sub

sub onReply(event as object)
    if not isCurrentTask(event) then return
    reply = event.getData()
    if m.uiResolutionRequestId <> invalid
        packet = ParseJson(reply)
        if type(packet) = "roAssociativeArray" and packet.id = m.uiResolutionRequestId
            m.uiResolutionRequestId = invalid
            ' The Task observes the display. The Scene knows its selected design resolution.
            scene = m.top.getScene()
            if scene <> invalid and scene.hasField("currentDesignResolution") and type(packet.facts) = "roAssociativeArray"
                packet.facts["designResolution"] = scene.currentDesignResolution
                reply = FormatJson(packet)
            end if
        end if
    end if
    m.top.reply = reply
end sub

sub onEvent(event as object)
    if not isCurrentTask(event) then return
    m.top.event = event.getData()
end sub

' The task answers every request itself, but some failures cannot be caught in
' BrightScript. If the task stops unexpectedly, answer the request it was
' working on so the caller does not wait for its timeout, and restart it (at
' most three times) so system and memory events keep arriving.
sub onTaskState(event as object)
    if not isCurrentTask(event) then return
    state = m.task.state
    if state <> "stop" and state <> "done" then return
    task = m.task
    m.task = invalid
    releaseDeviceFactsObservers(task)
    if m.disposing = true then return
    if m.lastRequestId <> invalid then m.top.reply = FormatJson({ id: m.lastRequestId, error: "Device facts task stopped" })
    m.lastRequestId = invalid
    if m.restarts = invalid then m.restarts = 0
    if m.restarts >= 3 then return
    m.restarts = m.restarts + 1
    startTask("")
end sub

function isCurrentTask(event as object) as boolean
    if m.task = invalid then return false
    source = event.getRoSGNode()
    if source = invalid then return false
    return m.task.isSameNode(source)
end function

' The JS side writes id as the last key; only the tail of a request is searched.
function requestId(command as string) as dynamic
    pattern = CreateObject("roRegex", """id"":([0-9]{1,15})\}$", "")
    if pattern = invalid then return invalid
    match = pattern.match(Right(command, 32))
    if type(match) <> "roArray" then return invalid
    if match.count() = 2 then return ParseJson(match[1])
    return invalid
end function
