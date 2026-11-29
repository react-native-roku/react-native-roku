' Wire protocol shared with src/scene/SdkTextRasterTransport.ts. Change both together.
function rasterProtocol() as integer
    return 3
end function

sub init()
    m.top.functionName = "runRaster"
end sub

sub runRaster()
    namespace = m.top.namespace
    if not CreateObject("roRegex", "^[a-zA-Z0-9-]{1,80}$", "").isMatch(namespace) then return
    m.directory = "tmp:/react-native-roku-text-" + namespace
    m.fs = CreateObject("roFileSystem")
    m.fs.createDirectory(m.directory)
    m.fonts = {}
    m.assetName = CreateObject("roRegex", "^text-[0-9]+\.png$", "")
    port = CreateObject("roMessagePort")
    m.top.observeField("command", port)
    command = m.top.command
    running = true
    while running
        if command <> "" then running = handleCommand(command)
        if running
            message = wait(0, port)
            if type(message) = "roSGNodeEvent" then command = message.getData() else command = ""
        end if
    end while
    removeTextAssets()
end sub

' Answers one request, always with a reply, so a bad request fails on its own
' instead of stopping the task. Returns false for a dispose request.
function handleCommand(command as string) as boolean
    id = requestId(command)
    reply = invalid
    running = true
    try
        request = ParseJson(command)
        if type(request) <> "roAssociativeArray"
            reply = { error: "Malformed native text raster request" }
        else if isString(request.type) and request.type = "dispose"
            running = false
        else
            if request.id <> invalid then id = request.id
            if not isNumber(request.version) or request.version <> rasterProtocol()
                reply = { error: "Native text raster protocol mismatch: rebuild the channel with matching react-native-roku sources" }
            else
                reply = rasterOperation(request)
            end if
        end if
    catch failure
        reply = { error: "Native text raster request failed: " + failure.message }
    end try
    if running
        reply.id = id
        reply.version = rasterProtocol()
        m.top.reply = FormatJson(reply)
    end if
    return running
end function

' The JS side writes id as the last key, so it can be read even from a request
' that does not parse. Only the tail is searched; write requests can be large.
function requestId(command as string) as dynamic
    match = CreateObject("roRegex", """id"":([0-9]{1,15})\}$", "").match(Right(command, 32))
    if match.count() = 2 then return ParseJson(match[1])
    return invalid
end function

function rasterOperation(request as object) as object
    if not isString(request.type) then return { error: "Unsupported native text operation" }
    if request.type = "mask" then return rasterMask(request)
    if request.type = "draw" then return drawTextAsset(request)
    if request.type = "write" then return writeTextAsset(request)
    if request.type = "delete" then return deleteTextAsset(request)
    return { error: "Unsupported native text operation" }
end function

function rasterMask(request as object) as object
    drawn = drawTextBitmap(request, &hFFFFFFFF, &h00000000, true)
    if drawn.error <> invalid then return drawn
    return maskPixels(drawn.bitmap, drawn.width, drawn.height)
end function

' Draws the text in its final colour and writes the PNG natively, so no pixels
' cross to JavaScript. Used for text without a shadow; a shadow needs the mask.
function drawTextAsset(request as object) as object
    if not isString(request.name) or not m.assetName.isMatch(request.name) then return { error: "Invalid native text asset name" }
    if GetInterface(request.color, "ifInt") = invalid then return { error: "Invalid native text colour" }
    ' Clear to the ink's own RGB with zero alpha, so antialiased edges blend
    ' towards the ink instead of towards black.
    drawn = drawTextBitmap(request, request.color, request.color and &hFFFFFF00, false)
    if drawn.error <> invalid then return drawn
    png = drawn.bitmap.getPng(0, 0, drawn.width, drawn.height)
    if png = invalid then return { error: "Native text bitmap encoding failed" }
    path = m.directory + "/" + request.name
    if not png.writeFile(path) then return { error: "Native text asset write failed" }
    return { uri: path }
end function

' Validates a draw request, then draws its commands into a new bitmap.
' Returns { bitmap, width, height } or { error }. A caller that reads pixels
' rather than a PNG asks for the drawing to be synchronized first.
function drawTextBitmap(request as object, color as integer, background as integer, synchronize as boolean) as object
    ' Validate everything before allocating a bitmap of up to 16 MB.
    if not isNumber(request.width) or not isNumber(request.height) then return { error: "Invalid native text bitmap dimensions" }
    if request.width < 1 or request.height < 1 or request.width > 2048 or request.height > 2048 then return { error: "Invalid native text bitmap dimensions" }
    width = Int(request.width)
    height = Int(request.height)
    if width <> request.width or height <> request.height then return { error: "Invalid native text bitmap dimensions" }
    if not isNumber(request.size) or not isNumber(request.layoutSize) or not isNumber(request.layoutLineHeight) then return { error: "Invalid native text font size" }
    if request.size < 1 or request.size > 512 or request.layoutSize < 1 or request.layoutSize > 512 then return { error: "Invalid native text font size" }
    if not isString(request.font) or Left(request.font, 11) <> "pkg:/fonts/" then return { error: "Text raster font must be packaged" }
    commands = request.commands
    if type(commands) <> "roArray" then return { error: "Native text commands must be a list" }
    if commands.count() > 4096 then return { error: "Native text command budget exceeded" }
    for each draw in commands
        if type(draw) <> "roAssociativeArray" then return { error: "Invalid native text command" }
        if not isString(draw.text) or not isNumber(draw.x) or not isNumber(draw.y) then return { error: "Invalid native text command" }
    end for
    registry = m.fonts[request.font]
    if registry = invalid
        registry = CreateObject("roFontRegistry")
        if not registry.register(request.font) then return { error: "Native raster font registration failed" }
        m.fonts[request.font] = registry
    end if
    families = registry.getFamilies()
    if families.count() <> 1 then return { error: "Native raster font family is ambiguous" }
    font = registry.getFont(families[0], request.size, false, false)
    if font = invalid then return { error: "Native raster font creation failed" }
    ' Native font engines round metrics at each size, so compare the face at the
    ' size the Label was measured with, not at the bitmap's scaled size.
    layoutFont = font
    if request.layoutSize <> request.size then layoutFont = registry.getFont(families[0], request.layoutSize, false, false)
    if layoutFont = invalid then return { error: "Native raster font creation failed" }
    if Abs(layoutFont.getOneLineHeight() - request.layoutLineHeight) > 2 then return { error: "Label and bitmap font line metrics differ" }
    bitmap = CreateObject("roBitmap", { width: width, height: height, alphaEnable: true })
    if bitmap = invalid then return { error: "Native text bitmap allocation failed" }
    bitmap.clear(background)
    for each draw in commands
        if not bitmap.drawText(draw.text, Int(draw.x + 0.5), Int(draw.y + 0.5), color, font) then return { error: "Native text drawing failed" }
    end for
    bitmap.finish()
    ' Roku OS 16 can return a transparent backing store to getByteArray until a
    ' PNG readback realizes the drawing.
    if synchronize and bitmap.getPng(0, 0, width, height) = invalid then return { error: "Native text bitmap synchronization failed" }
    return { bitmap: bitmap, width: width, height: height }
end function

' Send the bitmap as RGBA with native calls only; JS reads the alpha channel.
' Extracting alpha in BrightScript is far slower than sending four times the
' bytes: a regex over the hex text of a 764x58 mask took 74 s on a Roku Ultra,
' past the 20 s request deadline, while this readback takes milliseconds.
function maskPixels(bitmap as object, width as integer, height as integer) as object
    rgba = bitmap.getByteArray(0, 0, width, height)
    if rgba = invalid then return { error: "Native text bitmap readback failed" }
    return { format: "rgba8", pixels: rgba.toBase64String() }
end function

function writeTextAsset(request as object) as object
    if not isString(request.name) or not m.assetName.isMatch(request.name) then return { error: "Invalid native text asset name" }
    if not isString(request.data) then return { error: "Invalid native text asset data" }
    path = m.directory + "/" + request.name
    bytes = CreateObject("roByteArray")
    bytes.fromBase64String(request.data)
    if not bytes.writeFile(path) then return { error: "Native text asset write failed" }
    return { uri: path }
end function

' Only files written by this transport (text-N.png in its own directory) can be
' removed. Removing a file that is already gone succeeds.
function deleteTextAsset(request as object) as object
    prefix = m.directory + "/"
    uri = request.uri
    if not isString(uri) or Left(uri, Len(prefix)) <> prefix then return { error: "Invalid native text asset path" }
    if not m.assetName.isMatch(Mid(uri, Len(prefix) + 1)) then return { error: "Invalid native text asset path" }
    if m.fs.exists(uri)
        if not m.fs.delete(uri) then return { error: "Native text asset removal failed" }
    end if
    return {}
end function

' Lists the directory rather than remembering paths, so files left by an earlier
' task that stopped unexpectedly are removed too.
sub removeTextAssets()
    try
        for each name in m.fs.getDirectoryListing(m.directory)
            m.fs.delete(m.directory + "/" + name)
        end for
        m.fs.delete(m.directory)
    catch failure
        print "react-native-roku: text asset cleanup failed: "; failure.message
    end try
end sub

function isString(value as dynamic) as boolean
    return GetInterface(value, "ifString") <> invalid
end function

function isNumber(value as dynamic) as boolean
    for each name in ["ifInt", "ifLongInt", "ifFloat", "ifDouble"]
        if GetInterface(value, name) <> invalid then return true
    end for
    return false
end function
