sub init()
    m.seekMode = ""
    m.seekTarget = invalid
    m.pauseAtBufferReady = false
    applyAudioMute()
    m.top.observeFieldScopedEx("state", "onAudioState")
    m.top.observeFieldScopedEx("bufferingStatus", "onSeekBufferStatus")
end sub

sub applyAudioMute()
    m.top.mute = m.top.rnrRequestedMute or m.seekMode <> ""
end sub

sub clearPendingSeek()
    m.seekMode = ""
    m.seekTarget = invalid
    m.pauseAtBufferReady = false
    applyAudioMute()
end sub

sub writePendingSeek()
    if m.seekTarget = invalid then return
    target = m.seekTarget
    m.seekTarget = invalid
    m.pauseAtBufferReady = false
    m.top.seek = target
end sub

sub onPausedSeek()
    m.seekMode = "hold"
    m.seekTarget = m.top.rnrPausedSeek
    applyAudioMute()
    m.top.autoplayAfterSeek = false
    if m.top.state = "paused" then writePendingSeek()
end sub

sub onPlayingSeek()
    m.seekTarget = m.top.rnrPlayingSeek
    if m.seekMode <> "resume" or m.top.state = "playing"
        writePendingSeek()
        clearPendingSeek()
    end if
end sub

' The Scene sets "exiting" when the channel is closing. Stop the decoder then so
' the firmware does not have to wait for it while it tears the channel down.
sub watchSceneExit()
    if m.watchingExit = true then return
    scene = m.top.getScene()
    if scene = invalid or not scene.hasField("exiting") then return
    m.watchingExit = true
    scene.observeFieldScoped("exiting", "onSceneExiting")
end sub

sub onSceneExiting(event as object)
    if event.getData() <> true then return
    m.top.control = "stop"
end sub

sub onAudioControl()
    watchSceneExit()
    control = m.top.rnrAudioControl
    if control = "pause" and m.seekMode = "resume"
        m.seekMode = "hold"
        m.top.autoplayAfterSeek = false
    else if control = "resume" or control = "play"
        if m.seekMode = "hold" and m.seekTarget <> invalid
            m.seekMode = "resume"
        else
            clearPendingSeek()
        end if
    else if control = "stop" and m.seekMode <> ""
        m.seekMode = "stop"
        m.seekTarget = invalid
    end if
    m.top.control = control
    if m.seekMode = "resume" and m.top.state = "playing"
        writePendingSeek()
        clearPendingSeek()
    end if
end sub

sub onAudioState(event as Object)
    state = event.getData()
    ' The SDK observes this copy of the decoder event. Native state observation
    ' remains owned by the component that must act during buffering.
    m.top.rnrAudioState = state
    if state = "stopped" or state = "finished" or state = "error"
        if m.seekMode <> "" then clearPendingSeek()
    else if m.seekMode = "hold"
        if state = "paused"
            m.pauseAtBufferReady = false
            writePendingSeek()
        else if state = "buffering"
            ' Pausing a seek before its buffer fills can leave the decoder
            ' stalled. Keep the output muted until Pause can take effect.
            m.pauseAtBufferReady = true
            onSeekBufferStatus()
        else if state = "playing"
            reassertSeekPause()
        end if
    else if m.seekMode = "resume" and state = "playing"
        writePendingSeek()
        clearPendingSeek()
    end if
end sub

sub onSeekBufferStatus()
    if m.seekMode <> "hold" or not m.pauseAtBufferReady or m.top.state <> "buffering" then return
    status = m.top.bufferingStatus
    if status = invalid then return
    percentage = status.percentage
    if percentage = invalid then return
    if GetInterface(percentage, "ifInt") = invalid and GetInterface(percentage, "ifLongInt") = invalid and GetInterface(percentage, "ifFloat") = invalid and GetInterface(percentage, "ifDouble") = invalid
        if m.warnedBufferPercentage <> true
            m.warnedBufferPercentage = true
            print "react-native-roku: audio buffering percentage is not numeric"
        end if
        return
    end if
    if percentage >= 100 then reassertSeekPause()
end sub

sub reassertSeekPause()
    m.pauseAtBufferReady = false
    m.top.control = "pause"
end sub
