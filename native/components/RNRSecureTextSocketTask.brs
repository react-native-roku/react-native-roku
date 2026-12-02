sub init()
    m.top.functionName = "runSecureTextSocket"
end sub

sub runSecureTextSocket()
    observing = false
    socket = invalid
    ' Always report "closed", even after an unexpected error, so the JS side
    ' retires the connection at once instead of waiting for its timeout.
    try
        port = CreateObject("roMessagePort")
        if port <> invalid
            observing = m.top.observeField("command", port)
        end if
        if observing
            request = parseSocketCommand(m.top.command)
            socket = openTextSocket(request, port)
            if socket <> invalid then handleSocketEvents(socket, request, port)
        end if
    catch failure
        print "react-native-roku: secure text socket failed"
    end try
    if socket <> invalid
        try
            socket.Close()
        catch failure
            print "react-native-roku: secure text socket close failed"
        end try
    end if
    if observing
        try
            m.top.unobserveField("command")
        catch failure
            print "react-native-roku: secure text socket observer cleanup failed"
        end try
    end if
    m.top.event = FormatJson({ type: "closed" })
end sub

function isSocketString(value as Dynamic) as Boolean
    kind = type(value)
    return kind = "String" or kind = "roString"
end function

function parseSocketCommand(value as Dynamic) as Dynamic
    if not isSocketString(value) then return invalid
    ' The host clears the field after a send to release the credential-bearing frame.
    if len(value) = 0 then return invalid
    return ParseJson(value)
end function

function openTextSocket(request as Dynamic, port as Object) as Dynamic
    if type(request) <> "roAssociativeArray" then return invalid
    if request.type <> "open" or not isSocketString(request.url) or not isSocketString(request.protocol) then return invalid
    if left(request.url, 6) <> "wss://" or len(request.url) > 2048 then return invalid
    if len(request.protocol) < 1 or len(request.protocol) > 128 then return invalid
    ' roWebSocket is newer than the component list in the pinned BrighterScript.
    ' bs:disable-next-line: 1129
    socket = CreateObject("roWebSocket")
    if socket = invalid then return invalid
    socket.SetMessagePort(port)
    if not socket.SetCertificatesFile("common:/certs/ca-bundle.crt") then return invalid
    if not socket.EnablePeerVerification(true) or not socket.EnableHostVerification(true) then return invalid
    if not socket.SetProtocols(request.protocol) or not socket.SetUrl(request.url) then return invalid
    socket.Open()
    return socket
end function

sub handleSocketEvents(socket as Object, request as Object, port as Object)
    verified = false
    sendPending = false
    clock = CreateObject("roTimespan")
    clock.Mark()
    while true
        if not verified and clock.TotalMilliseconds() >= 7000 then exit while
        message = wait(250, port)
        if type(message) = "roSGNodeEvent"
            command = parseSocketCommand(message.getData())
            if type(command) = "roAssociativeArray"
                if command.type = "close" then exit while
                if command.type = "send"
                    if not verified or sendPending or not isSocketString(command.text) then exit while
                    if len(command.text) > 262144 then exit while
                    sendPending = true
                    result = socket.Send(command.text)
                    if result = invalid then exit while
                end if
            end if
        else if type(message) = "roWebSocketEvent"
            kind = message.GetType()
            info = message.GetInfo()
            if kind = 1
                if verified or info.EffectiveUrl <> request.url or info.Protocol <> request.protocol then exit while
                verified = true
                m.top.event = FormatJson({ type: "open", url: info.EffectiveUrl, protocol: info.Protocol })
            else if kind = 2 or kind = 3 or kind = 6
                exit while
            else if kind = 4 and sendPending and info.Opcode = 1
                sendPending = false
                m.top.event = FormatJson({ type: "sent" })
            else if kind = 5
                if not verified or len(info.Text) > 1048576 then exit while
                m.top.event = FormatJson({ type: "text", text: info.Text })
            end if
        end if
    end while
end sub
