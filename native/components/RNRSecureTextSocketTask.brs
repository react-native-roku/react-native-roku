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
            socket = configureTextSocket(request, port)
            if socket <> invalid
                socket.Open()
                handleSocketEvents(socket, request, port)
            end if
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

function isSocketInteger(value as Dynamic) as Boolean
    kind = type(value)
    return kind = "Integer" or kind = "roInt" or kind = "LongInteger" or kind = "roLongInteger"
end function

function parseSocketCommand(value as Dynamic) as Dynamic
    if not isSocketString(value) then return invalid
    ' The host clears the field after a send to release the credential-bearing frame.
    ' A send can contain up to 262144 bytes, with up to six JSON characters
    ' per byte for escapes and a small command envelope.
    if len(value) = 0 or len(value) > 1573120 then return invalid
    command = ParseJson(value)
    if type(command) <> "roAssociativeArray" then return invalid
    if not isSocketString(command.type) then return invalid
    return command
end function

function configureTextSocket(request as Dynamic, port as Object) as Dynamic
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
    return socket
end function

sub handleSocketEvents(socket as Object, request as Object, port as Object)
    verified = false
    sendPending = false
    clock = CreateObject("roTimespan")
    if clock = invalid then return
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
            if kind = 2 or kind = 3 or kind = 6 then exit while
            if kind = 1 or (kind = 4 and sendPending) or kind = 5
                info = message.GetInfo()
                if type(info) <> "roAssociativeArray" then exit while
                if kind = 1
                    if not isSocketString(info.EffectiveUrl) or not isSocketString(info.Protocol) then exit while
                    if verified or info.EffectiveUrl <> request.url or info.Protocol <> request.protocol then exit while
                    verified = true
                    m.top.event = FormatJson({ type: "open", url: info.EffectiveUrl, protocol: info.Protocol })
                else if kind = 4
                    if not isSocketInteger(info.Opcode) then exit while
                    if info.Opcode = 1
                        sendPending = false
                        m.top.event = FormatJson({ type: "sent" })
                    end if
                else
                    if not verified or not isSocketString(info.Text) then exit while
                    if len(info.Text) > 1048576 then exit while
                    m.top.event = FormatJson({ type: "text", text: info.Text })
                end if
            end if
        end if
    end while
end sub
