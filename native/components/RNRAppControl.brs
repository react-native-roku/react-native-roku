' Local text rasters are decoded synchronously in the existing host control.
' Each presentation has its own pair of refs, even when many share a batch.
sub onBitmapLabelPresentation(event as object)
    image = event.getData()
    if type(image) <> "roAssociativeArray" then return
    poster = image.poster
    label = image.label
    if poster = invalid or label = invalid then return
    m.top.bitmapLabelPresentation = {}
    uri = image.uri
    if uri = ""
        poster.visible = false
        poster.uri = ""
        label.visible = true
        return
    end if
    poster.width = image.width
    poster.height = image.height
    poster.translation = [image.x, image.y]
    poster.uri = uri
    ready = poster.loadStatus = "ready"
    poster.visible = ready
    label.visible = not ready
end sub

sub onFocusSample(event as object)
    target = m.top.focusSampleTarget
    previous = m.top.focusSamplePrevious
    m.top.focusSampleTarget = invalid
    m.top.focusSamplePrevious = invalid
    index = -1
    if target <> invalid and target.hasFocus()
        index = 0
    else if previous <> invalid and previous.hasFocus()
        index = 1
    end if
    m.top.focusSampleReply = FormatJson(event.getData()) + ":" + FormatJson(index)
end sub

sub onExitRequested()
    if m.top.exitRequested
        scene = m.top.getScene()
        if scene <> invalid then scene.exitRequested = true
    end if
end sub

sub init()
    m.top.observeFieldScoped("textEntryRequest", "onTextEntryRequest")
end sub

sub onTextEntryRequest(event as object)
    ' Read this event's payload, not a field that another queued request changed.
    payload = event.getData()
    if payload = "" then return
    m.top.textEntryRequest = ""
    ' JS limits the text to 4096 UTF-16 units and the title to 256. Even when
    ' every unit is escaped, a valid JSON wire packet is smaller than 32 KiB.
    request = invalid
    if Len(payload) <= 32768 then request = ParseJson(payload)
    if not validTextEntryPacket(request)
        if m.warnedTextEntryPacket <> true
            m.warnedTextEntryPacket = true
            print "react-native-roku: ignored a malformed native text entry request"
        end if
        return
    end if
    if request.revision = invalid then request.revision = 0
    if request.update = true
        if m.textEntryDialog <> invalid
            if m.textEntryId = request.id and m.textEntryClosing = false
                if request.revision > m.textEntryRevision
                    m.textEntryRevision = request.revision
                    m.textEntryText = request.text
                    m.textEntryDialog.text = request.text
                    publishTextEntryCaret()
                end if
                return
            end if
        end if
        if m.textEntryNext <> invalid
            if m.textEntryNext.id = request.id
                if request.revision > m.textEntryNext.revision
                    m.textEntryNext.text = request.text
                    m.textEntryNext.revision = request.revision
                end if
            end if
        end if
        return
    end if
    if request.close = true
        if m.textEntryNext <> invalid
            if m.textEntryNext.id = request.id
                m.textEntryNext = invalid
                publishTextEntryReply(request.id, invalid, false, 0)
                return
            end if
        end if
        if m.textEntryDialog <> invalid
            if m.textEntryId = request.id
                requestTextEntryClose(invalid)
                return
            end if
        end if
        publishTextEntryReply(request.id, invalid, false, 0)
        return
    end if
    if m.textEntryDialog <> invalid
        ' Keep one successor; canceled queued editors never became a native dialog.
        if m.textEntryNext <> invalid then publishTextEntryReply(m.textEntryNext.id, invalid, false, 0)
        m.textEntryNext = request
        requestTextEntryClose(invalid)
        return
    end if
    openTextEntryDialog(request)
end sub

function validTextEntryPacket(request as dynamic) as boolean
    if type(request) <> "roAssociativeArray" then return false
    if not isTextEntryInteger(request.version) or request.version <> 2 then return false
    if not isTextEntryInteger(request.id) or request.id < 1 then return false
    if request.revision <> invalid
        if not isTextEntryInteger(request.revision) or request.revision < 0 then return false
    end if
    if request.close <> invalid and GetInterface(request.close, "ifBoolean") = invalid then return false
    if request.update <> invalid and GetInterface(request.update, "ifBoolean") = invalid then return false
    if request.close = true then return request.update <> true
    if GetInterface(request.text, "ifString") = invalid or Len(request.text) > 4096 then return false
    if request.update = true then return true
    if GetInterface(request.title, "ifString") = invalid or Len(request.title) > 256 then return false
    if GetInterface(request.domain, "ifString") = invalid then return false
    domain = request.domain
    if domain <> "generic" and domain <> "numeric" and domain <> "email" and domain <> "password" then return false
    if GetInterface(request.secure, "ifBoolean") = invalid then return false
    if not isTextEntryInteger(request.maxLength) or request.maxLength < 1 or request.maxLength > 4096 then return false
    if request.observeChanges <> invalid and GetInterface(request.observeChanges, "ifBoolean") = invalid then return false
    if request.observeSelection <> invalid and GetInterface(request.observeSelection, "ifBoolean") = invalid then return false
    return true
end function

function isTextEntryInteger(value as dynamic) as boolean
    return GetInterface(value, "ifInt") <> invalid or GetInterface(value, "ifLongInt") <> invalid
end function

sub openTextEntryDialog(request as object)
    scene = m.top.getScene()
    if scene = invalid
        publishTextEntryReply(request.id, invalid, false, 0)
        return
    end if
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    editor = invalid
    if dialog <> invalid then editor = dialog.textEditBox
    if editor = invalid
        publishTextEntryReply(request.id, invalid, false, 0)
        return
    end if
    dialog.id = "rnr-text-entry-" + FormatJson(request.id)
    dialog.title = request.title
    dialog.keyboardDomain = request.domain
    dialog.buttons = ["OK", "Cancel"]
    editor.secureMode = request.secure
    editor.maxTextLength = request.maxLength
    dialog.text = request.text
    if not observeTextEntryLifecycle(dialog)
        releaseTextEntryFields(dialog, ["buttonSelected", "wasClosed"])
        publishTextEntryReply(request.id, invalid, false, 0)
        return
    end if
    m.textEntryId = request.id
    m.textEntryResult = invalid
    m.textEntryClosing = false
    m.textEntryRevision = 0
    m.textEntrySequence = 0
    m.textEntryObserveChanges = (request.observeChanges = true)
    m.textEntryObserveSelection = (request.observeSelection = true)
    m.textEntryText = request.text
    if request.revision <> invalid then m.textEntryRevision = request.revision
    if m.textEntryObserveChanges
        m.textEntryObserveChanges = observeTextEntryField(dialog, "text", "onTextEntryText")
        if not m.textEntryObserveChanges then warnTextEntryObservation()
    end if
    if m.textEntryObserveSelection
        cursorObserved = observeTextEntryField(editor, "cursorPosition", "onTextEntryCaret")
        textObserved = observeTextEntryField(editor, "text", "onTextEntryCaret")
        m.textEntryObserveSelection = cursorObserved or textObserved
        if not cursorObserved or not textObserved then warnTextEntryObservation()
    end if
    m.textEntryDialog = dialog
    scene.dialog = dialog
    publishTextEntryCaret()
end sub

function observeTextEntryLifecycle(dialog as object) as boolean
    if not observeTextEntryField(dialog, "buttonSelected", "onTextEntryButton") then return false
    return observeTextEntryField(dialog, "wasClosed", "onTextEntryClosed")
end function

function observeTextEntryField(node as object, field as string, callback as string) as boolean
    try
        return node.observeFieldScoped(field, callback)
    catch failure
        return false
    end try
end function

sub warnTextEntryObservation()
    if m.warnedTextEntryObservation = true then return
    m.warnedTextEntryObservation = true
    print "react-native-roku: some native text entry observations are unavailable"
end sub

sub releaseTextEntryFields(node as object, fields as object)
    for each field in fields
        try
            node.unobserveFieldScoped(field)
        catch failure
            ' Other fields still need to be detached.
        end try
    end for
end sub

sub onTextEntryText(event as object)
    if m.textEntryDialog = invalid then return
    if m.textEntryClosing = true then return
    if event.getNode() <> m.textEntryDialog.id then return
    value = event.getData()
    ' Reject queued observations from before a controlled update. Publish only
    ' the currently observed native draft, never a programmatic echo or clear.
    if value <> m.textEntryDialog.text or value = m.textEntryText then return
    m.textEntryText = value
    m.textEntrySequence = m.textEntrySequence + 1
    packet = { version: 2, id: m.textEntryId, draft: true, text: value, revision: m.textEntryRevision, sequence: m.textEntrySequence }
    prefix = textEntryPrefix()
    if prefix <> invalid then packet.prefix = prefix
    m.top.textEntryReply = FormatJson(packet)
end sub

function textEntryPrefix() as dynamic
    if m.textEntryDialog = invalid or m.textEntryClosing = true then return invalid
    if m.textEntryObserveSelection = false then return invalid
    editor = m.textEntryDialog.textEditBox
    if editor = invalid then return invalid
    text = m.textEntryDialog.text
    if editor.text <> text then return invalid
    cursor = editor.cursorPosition
    if not isTextEntryInteger(cursor) then return invalid
    if cursor < 0 or cursor > text.Len() then return invalid
    ' Use the native string prefix so JS can compute UTF-16 offsets without
    ' assuming that SceneGraph and JavaScript count characters the same way.
    return text.Left(cursor)
end function

sub publishTextEntryCaret()
    prefix = textEntryPrefix()
    if prefix = invalid then return
    m.textEntrySequence = m.textEntrySequence + 1
    m.top.textEntryReply = FormatJson({ version: 2, id: m.textEntryId, caret: true, text: m.textEntryDialog.text, prefix: prefix, revision: m.textEntryRevision, sequence: m.textEntrySequence })
end sub

sub onTextEntryCaret(event as object)
    if m.textEntryDialog = invalid or m.textEntryClosing = true then return
    editor = m.textEntryDialog.textEditBox
    if editor = invalid then return
    ' Internal edit boxes need not have an ID. Compare actual native nodes so
    ' a queued event from a retired dialog cannot attach to its successor.
    owner = event.getRoSGNode()
    if owner = invalid then return
    if not editor.isSameNode(owner) then return
    if LCase(event.getField()) = "cursorposition"
        if event.getData() <> editor.cursorPosition then return
    else
        if event.getData() <> editor.text then return
    end if
    publishTextEntryCaret()
end sub

sub onTextEntryButton(event as object)
    if m.textEntryDialog = invalid then return
    if event.getNode() <> m.textEntryDialog.id then return
    value = invalid
    if event.getData() = 0 then value = m.textEntryDialog.text
    requestTextEntryClose(value)
end sub

sub requestTextEntryClose(value)
    if m.textEntryDialog = invalid then return
    if m.textEntryClosing = true then return
    m.textEntryClosing = true
    m.textEntryResult = value
    m.textEntryText = ""
    m.textEntryDialog.text = ""
    ' Keep the scoped close observer until native dismissal is acknowledged.
    m.textEntryDialog.close = true
end sub

sub onTextEntryClosed(event as object)
    if m.textEntryDialog = invalid then return
    if event.getNode() <> m.textEntryDialog.id then return
    dialog = m.textEntryDialog
    id = m.textEntryId
    value = m.textEntryResult
    revision = m.textEntryRevision
    m.textEntryDialog = invalid
    m.textEntryId = invalid
    m.textEntryResult = invalid
    m.textEntryText = ""
    m.textEntryClosing = false
    releaseTextEntryFields(dialog, ["buttonSelected", "wasClosed", "text"])
    try
        editor = dialog.textEditBox
        if editor <> invalid then releaseTextEntryFields(editor, ["cursorPosition", "text"])
    catch failure
        ' The editor can retire before the close observation is delivered.
    end try
    try
        dialog.text = ""
    catch failure
        ' A retired dialog can already have discarded its text field.
    end try
    ' Only this actual wasClosed observation may assert closed=true.
    publishTextEntryReply(id, value, true, revision)
    nextRequest = m.textEntryNext
    m.textEntryNext = invalid
    if nextRequest <> invalid then openTextEntryDialog(nextRequest)
end sub

sub publishTextEntryReply(id, value, observed as boolean, revision)
    m.top.textEntryReply = FormatJson({ version: 2, id: id, text: value, closed: observed, revision: revision })
end sub
