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
    packet = ParseJson(m.top.request)
    if packet = invalid
        m.top.reply = FormatJson({ ok: false, error: "Invalid file request" })
        return
    end if
    m.top.reply = FormatJson(performFileRequest(packet))
end sub

function performFileRequest(packet as object) as object
    op = packet.op
    path = packet.uri
    writing = op = "write" or op = "delete" or op = "mkdir" or op = "move"
    if not permittedPath(path, writing) then return { ok: false, error: "Unsupported file path" }
    fs = CreateObject("roFileSystem")
    if op = "info"
        info = fs.Stat(path)
        if info = invalid then return { ok: true, value: { exists: false, uri: path } }
        if not info.DoesExist("type") then return { ok: true, value: { exists: false, uri: path } }
        details = { exists: true, uri: path, "isDirectory": info.type = "directory" }
        if info.DoesExist("size") then details.size = info.size
        return { ok: true, value: details }
    else if op = "list"
        listing = fs.GetDirectoryListing(path)
        if listing <> invalid then return { ok: true, value: listing }
    else if op = "read"
        bytes = CreateObject("roByteArray")
        if bytes.ReadFile(path) then return { ok: true, value: bytes.ToBase64String() }
    else if op = "readRange"
        return readFileRange(fs, packet, path)
    else if op = "hash"
        return hashFile(fs, packet.algorithm, path)
    else if op = "write"
        if GetInterface(packet.base64, "ifString") = invalid then return { ok: false, error: "Expected base64 file data" }
        bytes = CreateObject("roByteArray")
        bytes.FromBase64String(packet.base64)
        if bytes.ToBase64String() <> packet.base64 then return { ok: false, error: "Invalid base64 file data" }
        if packet.append = true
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

function hashFile(fs as object, algorithm as dynamic, path as string) as object
    if GetInterface(algorithm, "ifString") = invalid then return { ok: false, error: "Expected a file digest algorithm" }
    info = fs.Stat(path)
    if info = invalid then return { ok: false, error: "Cannot hash a missing file" }
    if info.type <> "file" or not info.DoesExist("size") then return { ok: false, error: "Cannot hash this path" }
    if info.size < 0 or info.size > 2147483647 then return { ok: false, error: "File exceeds Roku's signed byte range" }
    digest = CreateObject("roEVPDigest")
    if digest = invalid then return { ok: false, error: "Roku file digests are unavailable" }
    if digest.Setup(algorithm) <> 0 then return { ok: false, error: "Unsupported file digest algorithm" }
    position = 0
    bytes = CreateObject("roByteArray")
    while position < info.size
        length = info.size - position
        if length > 262144 then length = 262144
        if not bytes.ReadFile(path, position, length) or bytes.Count() <> length then return { ok: false, error: "Roku could not read all bytes for the file digest" }
        digest.Update(bytes)
        position = position + length
    end while
    return { ok: true, value: digest.Final() }
end function


function readFileRange(fs as object, packet as object, path as string) as object
    if GetInterface(packet.position, "ifInt") = invalid or GetInterface(packet.length, "ifInt") = invalid then return { ok: false, error: "Expected integer range coordinates" }
    if packet.position < 0 or packet.length < 0 then return { ok: false, error: "Expected nonnegative range coordinates" }
    info = fs.Stat(path)
    if info = invalid then return { ok: false, error: "Cannot read a missing file" }
    if info.type <> "file" or not info.DoesExist("size") then return { ok: false, error: "Cannot read a range from this path" }
    remaining = info.size - packet.position
    if remaining <= 0 or packet.length = 0 then return { ok: true, value: "" }
    length = packet.length
    if length > remaining then length = remaining
    bytes = CreateObject("roByteArray")
    if bytes.ReadFile(path, packet.position, length) then return { ok: true, value: bytes.ToBase64String() }
    return { ok: false, error: "Roku could not read the requested file range" }
end function
