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
    writing = op = "write" or op = "delete" or op = "mkdir" or op = "move" or op = "download"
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
    else if op = "readRange"
        return readFileRange(fs, packet, path)
    else if op = "hash"
        return hashFile(fs, packet.algorithm, path)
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
    else if op = "download"
        return downloadFile(fs, packet, path)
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


function stagedFileSize(fs as object, staging as string) as dynamic
    info = fs.Stat(staging)
    if info = invalid then return invalid
    if info.type = "file" and info.DoesExist("size") then return info.size
    return invalid
end function

function waitForDownload(fs as object, port as object, staging as string, progress as dynamic) as dynamic
    ' Settle before the SceneGraph file-request port's 30-second deadline.
    if progress <> true then return Wait(25000, port)
    elapsed = CreateObject("roTimespan")
    elapsed.Mark()
    last = 0
    while true
        delay = 25000 - elapsed.TotalMilliseconds()
        if delay <= 0 then return invalid
        if delay > 250 then delay = 250
        response = Wait(delay, port)
        if Type(response) = "roUrlEvent" then return response
        size = stagedFileSize(fs, staging)
        if size <> invalid
            if size > last
                last = size
                m.top.reply = FormatJson({ progress: last })
            end if
        end if
    end while
end function

function downloadFile(fs as object, packet as object, destination as string) as object
    staging = packet.stagingUri
    if not permittedPath(staging, true) or staging = destination then return { ok: false, error: "Unsupported download staging path" }
    if GetInterface(packet.url, "ifString") = invalid then return { ok: false, error: "Expected a download URL" }
    if Left(packet.url, 7) <> "http://" and Left(packet.url, 8) <> "https://" then return { ok: false, error: "Expected an HTTP download URL" }
    backup = staging + ".previous"
    if fs.Exists(staging) or fs.Exists(backup) then return { ok: false, error: "Download staging path is occupied" }
    if fs.Exists(destination) and packet.overwrite <> true then return { ok: false, error: "Download destination already exists" }
    xfer = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    xfer.SetMessagePort(port)
    xfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    xfer.SetUrl(packet.url)
    if GetInterface(packet.headers, "ifAssociativeArray") <> invalid then xfer.SetHeaders(packet.headers)
    if not xfer.AsyncGetToFile(staging)
        fs.Delete(staging)
        return { ok: false, error: "Roku could not start the file download" }
    end if
    response = waitForDownload(fs, port, staging, packet.reportProgress)
    if Type(response) <> "roUrlEvent"
        xfer.AsyncCancel()
        fs.Delete(staging)
        return { ok: false, error: "Roku file download timed out" }
    end if
    status = response.GetResponseCode()
    if status < 200 or status >= 300
        fs.Delete(staging)
        if packet.reportResult = true and status >= 100 and status <= 599 then return { ok: true, value: { statusCode: status, bytesWritten: 0 } }
        return { ok: false, error: "Roku file download failed with HTTP status " + status.ToStr() }
    end if
    bytesWritten = invalid
    if packet.reportResult = true
        bytesWritten = stagedFileSize(fs, staging)
        if bytesWritten = invalid
            fs.Delete(staging)
            return { ok: false, error: "Roku could not confirm the download size" }
        end if
    end if
    moved = false
    if fs.Exists(destination)
        info = fs.Stat(destination)
        isFile = false
        if info <> invalid then isFile = info.type = "file"
        if packet.overwrite <> true or not isFile
            fs.Delete(staging)
            return { ok: false, error: "Download destination is occupied" }
        end if
        moved = fs.Rename(destination, backup)
        if not moved
            fs.Delete(staging)
            return { ok: false, error: "Could not move the preceding download aside" }
        end if
    end if
    if not fs.Rename(staging, destination)
        fs.Delete(staging)
        if moved then fs.Rename(backup, destination)
        return { ok: false, error: "Could not finalize the downloaded file" }
    end if
    if moved then fs.Delete(backup)
    if bytesWritten <> invalid then return { ok: true, value: { statusCode: status, bytesWritten: bytesWritten } }
    return { ok: true }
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
