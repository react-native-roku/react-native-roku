sub init()
    m.top.functionName = "runFileRequest"
end sub

function permittedPath(path as dynamic, writing as boolean) as boolean
    if GetInterface(path, "ifString") = invalid then return false
    drive = path.Tokenize(":")
    if drive.Count() <> 2 then return false
    if drive[0] <> "tmp" and drive[0] <> "cachefs" and (writing or drive[0] <> "pkg") then return false
    if Left(drive[1], 1) <> "/" or (writing and Len(drive[1]) < 2) then return false
    parts = drive[1].Tokenize("/")
    if writing and parts.Count() = 0 then return false
    if path <> drive[0] + ":" + drive[1] then return false
    for each part in parts
        if part = ".." or part = "." or Instr(1, part, Chr(92)) > 0 then return false
    end for
    return true
end function

sub runFileRequest()
    try
        packet = ParseJson(m.top.request)
        if type(packet) <> "roAssociativeArray"
            m.top.reply = FormatJson({ ok: false, error: "Invalid file request" })
            return
        end if
        m.top.reply = FormatJson(performFileRequest(packet))
    catch failure
        ' Reply even when a firmware operation throws, so the caller can recover.
        m.top.reply = FormatJson({ ok: false, error: "Roku file request failed" })
    end try
end sub

function performFileRequest(packet as object) as object
    op = packet.op
    if GetInterface(op, "ifString") = invalid then return { ok: false, error: "Expected a file operation" }
    path = packet.uri
    writing = op = "write" or op = "delete" or op = "mkdir" or op = "move"
    if not permittedPath(path, writing) then return { ok: false, error: "Unsupported file path" }
    fs = CreateObject("roFileSystem")
    if fs = invalid then return { ok: false, error: "Roku file service is unavailable" }
    if op = "info"
        info = fs.Stat(path)
        if info = invalid then return { ok: true, value: { exists: false, uri: path } }
        if type(info) <> "roAssociativeArray" then return { ok: false, error: "Invalid Roku file metadata" }
        if GetInterface(info.type, "ifString") = invalid then return { ok: false, error: "Invalid Roku file metadata" }
        details = { exists: true, uri: path, "isDirectory": info.type = "directory" }
        kind = type(info.size)
        if kind = "Integer" or kind = "roInt" or kind = "LongInteger" or kind = "roLongInteger"
            if info.size >= 0 then details.size = info.size
        end if
        return { ok: true, value: details }
    else if op = "list"
        listing = fs.GetDirectoryListing(path)
        if listing <> invalid then return { ok: true, value: listing }
    else if op = "read"
        bytes = CreateObject("roByteArray")
        if bytes = invalid then return { ok: false, error: "Roku file buffer is unavailable" }
        if bytes.ReadFile(path) then return { ok: true, value: bytes.ToBase64String() }
    else if op = "write"
        if GetInterface(packet.base64, "ifString") = invalid then return { ok: false, error: "Expected base64 file data" }
        append = false
        if packet.DoesExist("append")
            kind = type(packet.append)
            if kind <> "Boolean" and kind <> "roBoolean" then return { ok: false, error: "Expected a boolean append option" }
            append = packet.append
        end if
        bytes = CreateObject("roByteArray")
        if bytes = invalid then return { ok: false, error: "Roku file buffer is unavailable" }
        bytes.FromBase64String(packet.base64)
        if bytes.ToBase64String() <> packet.base64 then return { ok: false, error: "Invalid base64 file data" }
        if append
            success = bytes.AppendFile(path)
        else
            success = bytes.WriteFile(path)
        end if
        if success then return { ok: true }
    else if op = "mkdir"
        if fs.CreateDirectory(path) then return { ok: true }
    else if op = "delete"
        if fs.Delete(path) then return { ok: true }
    else if op = "copy" or op = "move"
        if not permittedPath(packet.to, true) then return { ok: false, error: "Unsupported destination" }
        if op = "copy"
            if fs.CopyFile(path, packet.to) then return { ok: true }
        else
            if fs.Rename(path, packet.to) then return { ok: true }
        end if
    end if
    return { ok: false, error: "Roku file operation failed: " + op }
end function
