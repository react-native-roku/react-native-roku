sub init()
    m.top.functionName = "runDeviceFacts"
end sub

sub runDeviceFacts()
    m.device = CreateObject("roDeviceInfo")
    if m.device = invalid then return
    m.routeEpoch = 0
    port = CreateObject("roMessagePort")
    if port = invalid then return
    if not m.top.observeField("command", port) then return
    m.memoryUsagePercent = 0
    monitor = invalid
    enabledEvents = []
    ' Reading the screen reader state is cheap and keeps its place ahead of the first reply.
    publishInitialScreenReader()
    command = m.top.command
    running = true
    setupPending = true
    networkPending = true
    while running
        ' The first request is answered before the firmware event registrations below,
        ' which block this thread and would otherwise delay the launch by their duration.
        if command <> "" then running = handleCommand(command)
        if running and setupPending
            setupPending = false
            monitor = startMemoryMonitor(port)
            if attachDeviceEventPort(port)
                deviceEvents = ["codec", "audioGuide", "focus", "link", "internet"]
                if monitor = invalid then deviceEvents.push("memory")
                for each eventName in deviceEvents
                    if configureDeviceEvent(eventName, true) then enabledEvents.push(eventName)
                end for
            end if
            ' A change made while the events were being registered has no event.
            republishScreenReader()
        end if
        ' Startup waits for the first reply; the network check comes after it.
        if running and networkPending and command <> ""
            networkPending = false
            publishNetwork()
        end if
        if running
            command = ""
            message = wait(0, port)
            if type(message) = "roSGNodeEvent"
                command = message.getData()
            else if type(message) = "roAppMemoryNotificationEvent"
                try
                    publishAppMemoryEvent(message.getInfo())
                catch failure
                    warnInvalidDeviceEvent()
                end try
            else if type(message) = "roDeviceInfoEvent"
                ' One unexpected event must not stop later requests and events.
                try
                    publishDeviceEvent(message.getInfo())
                catch failure
                    print "react-native-roku: device event failed: "; failure.message
                end try
            end if
        end if
    end while
    for each eventName in enabledEvents
        configureDeviceEvent(eventName, false)
    end for
    if monitor <> invalid
        try
            monitor.EnableMemoryWarningEvent(false)
        catch failure
            print "react-native-roku: could not disable app memory events"
        end try
    end if
end sub

function startMemoryMonitor(port as object) as dynamic
    try
        monitor = CreateObject("roAppMemoryMonitor")
        if monitor <> invalid
            monitor.setMessagePort(port)
            if monitor.EnableMemoryWarningEvent(true) = true then return monitor
        end if
    catch failure
        ' DeviceInfo below is the fallback when the firmware refuses registration.
    end try
    print "react-native-roku: app memory events are unavailable; using general memory events"
    return invalid
end function

sub publishAppMemoryEvent(info as dynamic)
    if type(info) <> "roAssociativeArray"
        warnInvalidDeviceEvent()
        return
    end if
    percent = info.memoryUsagePercent
    if GetInterface(percent, "ifInt") = invalid and GetInterface(percent, "ifLongInt") = invalid
        warnInvalidDeviceEvent()
        return
    end if
    previous = m.memoryUsagePercent
    m.memoryUsagePercent = percent
    ' The OS notifies on falling thresholds too. Announce rising pressure and recovery.
    if percent >= 80 and percent > previous
        level = "warning"
        if percent >= 95 then level = "critical"
        m.top.event = FormatJson({ type: "memory", level: level })
    else if percent < 80 and previous >= 80
        m.top.event = FormatJson({ type: "memory", level: "normal" })
    end if
end sub

function attachDeviceEventPort(port as object) as boolean
    try
        m.device.setMessagePort(port)
        return true
    catch failure
        print "react-native-roku: device events are unavailable"
        return false
    end try
end function

function configureDeviceEvent(eventName as string, enabled as boolean) as boolean
    accepted = true
    try
        if eventName = "codec"
            m.device.enableCodecCapChangedEvent(enabled)
        else if eventName = "audioGuide"
            m.device.enableAudioGuideChangedEvent(enabled)
        else if eventName = "focus"
            m.device.enableAppFocusEvent(enabled)
        else if eventName = "memory"
            m.device.enableLowGeneralMemoryEvent(enabled)
        else if eventName = "link"
            accepted = m.device.enableLinkStatusEvent(enabled)
        else if eventName = "internet"
            accepted = m.device.enableInternetStatusEvent(enabled)
        end if
    catch failure
        accepted = false
    end try
    if enabled and not accepted then print "react-native-roku: device event unavailable: "; eventName
    return accepted
end function

sub publishInitialScreenReader()
    try
        m.screenReader = m.device.isAudioGuideEnabled()
        m.top.event = FormatJson({ type: "system", snapshot: { "screenReader": m.screenReader } })
    catch failure
        print "react-native-roku: initial audio guide state unavailable"
    end try
end sub

sub republishScreenReader()
    try
        current = m.device.isAudioGuideEnabled()
        if current <> m.screenReader
            m.screenReader = current
            m.top.event = FormatJson({ type: "system", snapshot: { "screenReader": current } })
        end if
    catch failure
        ' The initial value stands.
    end try
end sub

' Answers one request, always with a reply, so a bad request fails on its own
' instead of stopping the task. Returns false for a dispose request.
function handleCommand(command as string) as boolean
    id = requestId(command)
    reply = invalid
    running = true
    try
        ' Allow the JS side's 16,384 UTF-16 units as UTF-8 plus the final id.
        if command.Len() > 65536
            m.top.reply = FormatJson({ id: id, error: "Device facts request exceeds the bridge limit" })
            return true
        end if
        request = ParseJson(command)
        if type(request) <> "roAssociativeArray"
            reply = { error: "Malformed device facts request" }
        else if isString(request.type) and request.type = "dispose"
            running = false
        else
            if request.id <> invalid then id = request.id
            reply = probeDeviceFacts(request)
        end if
    catch failure
        reply = { error: "Device facts request failed: " + failure.message }
    end try
    if running
        reply.id = id
        m.top.reply = FormatJson(reply)
    end if
    return running
end function

' The JS side writes id as the last key, so it can be read even from a request
' that does not parse.
function requestId(command as string) as dynamic
    pattern = CreateObject("roRegex", """id"":([0-9]{1,15})\}$", "")
    if pattern = invalid then return invalid
    match = pattern.match(Right(command, 32))
    if type(match) <> "roArray" then return invalid
    if match.count() = 2 then return ParseJson(match[1])
    return invalid
end function

' BrightScript lowercases unquoted keys in a literal. Quote the camelCase keys
' that the JS side reads.
sub publishDeviceEvent(info as dynamic)
    if type(info) <> "roAssociativeArray"
        warnInvalidDeviceEvent()
        return
    end if
    audioChanged = eventBoolean(info, "audioCodecCapabilityChanged")
    videoChanged = eventBoolean(info, "videoCodecCapabilityChanged")
    if audioChanged = true or videoChanged = true
        m.routeEpoch = m.routeEpoch + 1
        m.top.event = FormatJson({ type: "capabilities", "routeEpoch": m.routeEpoch })
    end if
    screenReader = eventBoolean(info, "audioGuideEnabled")
    if screenReader <> invalid
        m.top.event = FormatJson({ type: "system", snapshot: { "screenReader": screenReader } })
    end if
    focused = eventBoolean(info, "appFocused")
    if focused <> invalid
        appState = "inactive"
        if focused = true then appState = "active"
        m.top.event = FormatJson({ type: "system", snapshot: { "appState": appState, "appFocused": focused } })
    end if
    if info.doesExist("generalMemoryLevel")
        memoryLevel = info.generalMemoryLevel
        if isString(memoryLevel) or GetInterface(memoryLevel, "ifInt") <> invalid or GetInterface(memoryLevel, "ifLongInt") <> invalid
            m.top.event = FormatJson({ type: "memory", level: memoryLevel })
        else
            warnInvalidDeviceEvent()
        end if
    end if
    if info.doesExist("linkStatus") or info.doesExist("internetStatus") then publishNetwork()
end sub

function eventBoolean(info as object, name as string) as dynamic
    if not info.doesExist(name) then return invalid
    value = info[name]
    if GetInterface(value, "ifBoolean") <> invalid then return value
    warnInvalidDeviceEvent()
    return invalid
end function

sub warnInvalidDeviceEvent()
    if m.warnedMalformedEvent = true then return
    m.warnedMalformedEvent = true
    print "react-native-roku: ignored a malformed device event field"
end sub

' Whether the device has a network link, which kind, and whether Roku last
' found the internet reachable. No addresses or network names cross.
sub publishNetwork()
    try
        linked = m.device.getLinkStatus()
    catch failure
        linked = invalid
    end try
    if GetInterface(linked, "ifBoolean") = invalid
        if m.warnedNetwork <> true
            m.warnedNetwork = true
            print "react-native-roku: network link facts are unavailable"
        end if
        return
    end if
    network = { connected: linked }
    try
        connection = m.device.getConnectionType()
    catch failure
        connection = invalid
    end try
    if isString(connection)
        network["connectionType"] = connection
    else if m.warnedConnection <> true
        m.warnedConnection = true
        print "react-native-roku: network connection type is unavailable"
    end if
    try
        internet = m.device.getInternetStatus()
    catch failure
        internet = invalid
    end try
    if GetInterface(internet, "ifBoolean") <> invalid
        network.internet = internet
    else if m.warnedInternet <> true
        m.warnedInternet = true
        print "react-native-roku: internet reachability facts are unavailable"
    end if
    m.top.event = FormatJson({ type: "system", snapshot: { network: network } })
end sub

function probeDeviceFacts(request as object) as object
    if type(request.video) <> "roArray" or type(request.audio) <> "roArray" then return { error: "Invalid decoder query arrays" }
    if request.video.count() > 32 or request.audio.count() > 32 then return { error: "Decoder query limit exceeded" }
    for each query in request.video
        if not isDecoderQuery(query) then return { error: "Invalid decoder query" }
    end for
    for each query in request.audio
        if not isDecoderQuery(query) then return { error: "Invalid decoder query" }
    end for
    video = {}
    audio = {}
    for each query in request.video
        video[query.id] = m.device.canDecodeVideo(query.format)
    end for
    for each query in request.audio
        audio[query.id] = m.device.canDecodeAudio(query.format)
    end for
    display = m.device.getDisplayProperties()
    if type(display) <> "roAssociativeArray" then display = {}
    uiResolution = invalid
    try
        ui = m.device.getUIResolution()
        if type(ui) = "roAssociativeArray" then uiResolution = { width: ui.width, height: ui.height }
    catch failure
        ' This optional display fact must never block startup or decoder admission.
    end try
    hdcp22 = false
    hdmi = CreateObject("roHdmiStatus")
    if hdmi <> invalid then hdcp22 = hdmi.isHdcpActive("2.2")
    return { facts: { schema: "react-native-roku-device-facts/v1", "timeZone": m.device.getTimeZone(), "clientId": m.device.getChannelClientId(), model: m.device.getModel(), firmware: m.device.getVersion(), "modelType": m.device.getModelType(), "videoMode": m.device.getVideoMode(), hdcp22: hdcp22, "audioOutput": m.device.getAudioOutputChannel(), "routeEpoch": m.routeEpoch, "uiResolution": uiResolution, video: video, audio: audio, display: { hdr10: display.hdr10, hdr10plus: display.hdr10plus, dolbyvision: display.dolbyvision, hlg: display.hlg } } }
end function

function isDecoderQuery(query as dynamic) as boolean
    if type(query) <> "roAssociativeArray" then return false
    return isString(query.id) and type(query.format) = "roAssociativeArray"
end function

function isString(value as dynamic) as boolean
    return GetInterface(value, "ifString") <> invalid
end function
