sub onRequest()
    request = m.top.request
    m.lastRequestId = requestId(request)
    if m.task = invalid
        m.task = CreateObject("roSGNode", "RNRTextRasterTask")
        m.task.namespace = m.top.namespace
        m.task.observeField("reply", "onReply")
        m.task.observeField("state", "onTaskState")
        m.task.command = request
        m.task.control = "RUN"
    else
        m.task.command = request
    end if
end sub

sub onReply()
    m.top.reply = m.task.reply
end sub

' The task answers every request itself, but some failures cannot be caught in
' BrightScript. If the task stops, answer the request it was working on so the
' caller does not wait for its timeout, and start a new task for the next one.
' A stop after dispose produces a reply nobody is waiting for, which is harmless.
sub onTaskState()
    if m.task = invalid then return
    state = m.task.state
    if state <> "stop" and state <> "done" then return
    m.task.unobserveField("reply")
    m.task.unobserveField("state")
    m.task = invalid
    if m.lastRequestId = invalid then return
    ' version matches rasterProtocol() in RNRTextRasterTask.brs.
    m.top.reply = FormatJson({ id: m.lastRequestId, version: 2, error: "Native text raster task stopped" })
    m.lastRequestId = invalid
end sub

' The JS side writes id as the last key; only the tail of a request is searched.
function requestId(command as string) as dynamic
    match = CreateObject("roRegex", """id"":([0-9]{1,15})\}$", "").match(Right(command, 32))
    if match.count() = 2 then return ParseJson(match[1])
    return invalid
end function
