sub init()
    m.animation = invalid
end sub

sub updateAnimationBounds()
    if m.animation = invalid
        loadAnimation()
        return
    end if
    applyAnimationBounds()
end sub

sub applyAnimationBounds()
    m.animation.width = m.top.width
    m.animation.height = m.top.height
    m.animation.loadWidth = m.top.width
    m.animation.loadHeight = m.top.height
    m.animation.loadDisplayMode = m.top.loadDisplayMode
end sub

sub applyAnimationControl()
    if m.animation <> invalid then m.animation.control = m.top.control
end sub

sub loadAnimation()
    if m.animation <> invalid
        m.animation.UnobserveFieldScoped("state")
        m.top.RemoveChild(m.animation)
        m.animation = invalid
    end if
    if m.top.uri = "" or m.top.width <= 0 or m.top.height <= 0 then return
    ' Feature detection stays on the device: older models lack this node, and
    ' the pinned validator's static SceneGraph catalog predates it.
    nodeType = "AnimatedImage"
    m.animation = CreateObject("roSGNode", nodeType)
    if m.animation = invalid
        m.top.animationState = "error:AnimatedImage is unavailable on this Roku."
        return
    end if
    applyAnimationBounds()
    m.animation.ObserveFieldScoped("state", "receiveAnimationState")
    m.top.AppendChild(m.animation)
    m.animation.mimeType = "video/lottie+json"
    m.animation.uri = m.top.uri
    applyAnimationControl()
end sub

sub receiveAnimationState()
    if m.animation = invalid then return
    if m.animation.state = "error"
        message = m.animation.error
        if GetInterface(message, "ifString") = invalid then message = "Roku could not decode the animation."
        m.top.animationState = "error:" + message
    else
        m.top.animationState = m.animation.state
    end if
end sub
