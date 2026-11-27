sub onRequest()
    request = m.top.request
    m.lastRequestId = requestId(request)
    ' Requests are small (the JS side caps them at 16 KB), so parsing here is cheap.
    parsed = ParseJson(request)
    if type(parsed) = "roAssociativeArray"
        if GetInterface(parsed.type, "ifString") <> invalid and parsed.type = "dispose" then m.disposing = true
    end if
    if m.task = invalid
        startTask(request)
    else
        m.task.command = request
    end if
end sub

sub startTask(command as string)
    m.task = CreateObject("roSGNode", "RNRDeviceFactsTask")
    m.task.observeField("reply", "onReply")
    m.task.observeField("event", "onEvent")
    m.task.observeField("state", "onTaskState")
    m.task.command = command
    m.task.control = "RUN"
end sub

sub onReply()
    m.top.reply = m.task.reply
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
