' Wire protocol shared with src/scene/SdkTextRasterTransport.ts. Change both together.
function rasterProtocol() as integer
    return 3
end function

sub init()
    m.top.functionName = "runRaster"
end sub

sub runRaster()
    namespace = m.top.namespace
    namespacePattern = CreateObject("roRegex", "^[a-zA-Z0-9-]{1,80}$", "")
    if namespacePattern = invalid then return
    if not namespacePattern.isMatch(namespace) then return
    m.assetName = CreateObject("roRegex", "^(text|icon)-[0-9]+\.png$", "")
    if m.assetName = invalid then return
    m.directory = "tmp:/react-native-roku-text-" + namespace
    m.fs = CreateObject("roFileSystem")
    if m.fs = invalid then return
    if not m.fs.createDirectory(m.directory)
        stat = m.fs.stat(m.directory)
        if stat = invalid then return
        if stat.type <> "directory" then return
    end if
    m.fonts = {}
    port = CreateObject("roMessagePort")
    if port = invalid then return
    if not m.top.observeField("command", port) then return
    command = m.top.command
    running = true
    while running
        if command <> "" then running = handleCommand(command)
        if running
            message = wait(0, port)
            if type(message) = "roSGNodeEvent" then command = message.getData() else command = ""
        end if
    end while
    m.canvas = invalid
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
    pattern = CreateObject("roRegex", """id"":([0-9]{1,15})\}$", "")
    if pattern = invalid then return invalid
    match = pattern.match(Right(command, 32))
    if type(match) <> "roArray" then return invalid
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
    ' Validate everything before allocating a bitmap of up to 16 MB.
    prepared = prepareTextRun(request)
    if prepared.error <> invalid then return prepared
    canvas = newTextBitmap(request, &h00000000)
    if canvas.error <> invalid then return canvas
    drawn = drawTextRun(canvas.bitmap, prepared, &hFFFFFFFF)
    if drawn.error <> invalid then return drawn
    canvas.bitmap.finish()
    ' Roku OS 16 can return a transparent backing store to getByteArray until a
    ' PNG readback realizes the drawing.
    if canvas.bitmap.getPng(0, 0, canvas.width, canvas.height) = invalid then return { error: "Native text bitmap synchronization failed" }
    return maskPixels(canvas.bitmap, canvas.width, canvas.height)
end function

' Draws one or more runs (a text, or the styled runs of one line) in their own
' colours, each over its shadow if it has one, into one bitmap and writes the
' PNG natively, so no pixels cross to JavaScript.
function drawTextAsset(request as object) as object
    if not isString(request.name) or not m.assetName.isMatch(request.name) then return { error: "Invalid native text asset name" }
    runs = request.runs
    if type(runs) <> "roArray" or runs.count() < 1 or runs.count() > 64 then return { error: "Native text draw needs 1-64 runs" }
    ' Validate every run before allocating a bitmap of up to 16 MB.
    prepared = []
    for each textRun in runs
        if type(textRun) <> "roAssociativeArray" or GetInterface(textRun.color, "ifInt") = invalid then return { error: "Invalid native text colour" }
        if textRun.shadow <> invalid and not isShadow(textRun.shadow) then return { error: "Invalid native text shadow" }
        ready = prepareTextRun(textRun)
        if ready.error <> invalid then return ready
        prepared.push(ready)
    end for
    ' Clear to an RGB with zero alpha that edges should blend towards: the first
    ' shadow's colour when there is one (the ink sits over it), else the first
    ' ink's, so antialiased edges do not blend towards black.
    background = runs[0].color and &hFFFFFF00
    for each textRun in runs
        if textRun.shadow <> invalid
            background = textRun.shadow.color and &hFFFFFF00
            exit for
        end if
    end for
    canvas = newTextBitmap(request, background)
    if canvas.error <> invalid then return canvas
    ' Shadows go under every run's ink.
    for index = 0 to runs.count() - 1
        if runs[index].shadow <> invalid
            shadowed = drawTextShadow(canvas, prepared[index], runs[index].shadow)
            if shadowed.error <> invalid then return shadowed
        end if
    end for
    for index = 0 to runs.count() - 1
        drawn = drawTextRun(canvas.bitmap, prepared[index], runs[index].color)
        if drawn.error <> invalid then return drawn
    end for
    canvas.bitmap.finish()
    png = canvas.bitmap.getPng(0, 0, canvas.width, canvas.height)
    if png = invalid then return { error: "Native text bitmap encoding failed" }
    path = m.directory + "/" + request.name
    if not png.writeFile(path) then return { error: "Native text asset write failed" }
    return { uri: path }
end function

' Validates the bitmap size before allocating up to 16 MB, then clears it.
' Returns { bitmap, width, height } or { error }.
function newTextBitmap(request as object, background as integer) as object
    if not isNumber(request.width) or not isNumber(request.height) then return { error: "Invalid native text bitmap dimensions" }
    if request.width < 1 or request.height < 1 or request.width > 2048 or request.height > 2048 then return { error: "Invalid native text bitmap dimensions" }
    width = Int(request.width)
    height = Int(request.height)
    if width <> request.width or height <> request.height then return { error: "Invalid native text bitmap dimensions" }
    if width * height > keptCanvasPixels()
        bitmap = CreateObject("roBitmap", { width: width, height: height, alphaEnable: true })
        if bitmap = invalid then return { error: "Native text bitmap allocation failed" }
        bitmap.clear(background)
        return { bitmap: bitmap, width: width, height: height }
    end if
    ' Allocating a bitmap waits for the render thread: on a Roku Stick (OS 16.0.4)
    ' it took 50-95 ms of a 130 ms text. Texts up to a small size share one kept
    ' canvas instead; each clears and reads back only its own top-left region.
    kept = m.canvas
    if kept = invalid or kept.getWidth() < width or kept.getHeight() < height
        keptWidth = width
        keptHeight = height
        if kept <> invalid
            if kept.getWidth() > keptWidth then keptWidth = kept.getWidth()
            if kept.getHeight() > keptHeight then keptHeight = kept.getHeight()
            if keptWidth * keptHeight > keptCanvasPixels()
                keptWidth = width
                keptHeight = height
            end if
        end if
        m.canvas = invalid
        kept = CreateObject("roBitmap", { width: keptWidth, height: keptHeight, alphaEnable: true })
        if kept = invalid then return { error: "Native text bitmap allocation failed" }
        m.canvas = kept
    end if
    ' Without blending the rectangle replaces the region's pixels, alpha included.
    kept.setAlphaEnable(false)
    kept.drawRect(0, 0, width, height, background)
    kept.setAlphaEnable(true)
    return { bitmap: kept, width: width, height: height }
end function

' The largest kept canvas, in pixels (512 KB): labels and titles fit, a large
' shadowed title gets a bitmap of its own that is released after its request.
function keptCanvasPixels() as integer
    return 131072
end function

' Validates one run's font and glyph commands. Returns { font, commands } or { error }.
function prepareTextRun(textRun as object) as object
    if not isNumber(textRun.size) or not isNumber(textRun.layoutSize) or not isNumber(textRun.layoutLineHeight) then return { error: "Invalid native text font size" }
    if textRun.size < 1 or textRun.size > 512 or textRun.layoutSize < 1 or textRun.layoutSize > 512 then return { error: "Invalid native text font size" }
    if not isString(textRun.font) or Left(textRun.font, 11) <> "pkg:/fonts/" then return { error: "Text raster font must be packaged" }
    commands = textRun.commands
    if type(commands) <> "roArray" then return { error: "Native text commands must be a list" }
    if commands.count() > 4096 then return { error: "Native text command budget exceeded" }
    for each draw in commands
        if type(draw) <> "roAssociativeArray" then return { error: "Invalid native text command" }
        if not isString(draw.text) or not isNumber(draw.x) or not isNumber(draw.y) then return { error: "Invalid native text command" }
        if draw.width <> invalid and (not isNumber(draw.width) or draw.width < 0) then return { error: "Invalid native text command" }
    end for
    registry = m.fonts[textRun.font]
    if registry = invalid
        registry = CreateObject("roFontRegistry")
        if registry = invalid then return { error: "Native raster font service unavailable" }
        if not registry.register(textRun.font) then return { error: "Native raster font registration failed" }
        m.fonts[textRun.font] = registry
    end if
    ' Firmware can return a list with array interfaces instead of a concrete roArray.
    families = registry.getFamilies()
    if GetInterface(families, "ifArray") = invalid or GetInterface(families, "ifArrayGet") = invalid then return { error: "Native raster font families are unavailable" }
    if families.count() <> 1 then return { error: "Native raster font family is ambiguous" }
    family = families[0]
    if not isString(family) then return { error: "Invalid native raster font family" }
    font = registry.getFont(family, textRun.size, false, false)
    if font = invalid then return { error: "Native raster font creation failed" }
    ' Native font engines round metrics at each size, so compare the face at the
    ' size the Label was measured with, not at the bitmap's scaled size.
    layoutFont = font
    if textRun.layoutSize <> textRun.size then layoutFont = registry.getFont(family, textRun.layoutSize, false, false)
    if layoutFont = invalid then return { error: "Native raster font creation failed" }
    if Abs(layoutFont.getOneLineHeight() - textRun.layoutLineHeight) > 2 then return { error: "Label and bitmap font line metrics differ" }
    return fitTextRun(registry, family, font, textRun.size, commands)
end function

' Hinted advances do not scale exactly: Inter at twice the measured size runs
' about 5% wider than twice the measured width, so a line could overflow its
' bitmap and lose its tail. When a line with a measured width is wider than it,
' draw the whole run at the largest smaller size where every line fits (down to
' 85%), with each baseline where the measured font put it.
function fitTextRun(registry as object, family as string, font as object, size as dynamic, commands as object) as object
    if textRunFits(font, commands) then return { font: font, commands: commands }
    fitted = font
    smallest = Int(size * 0.85 + 0.5)
    candidate = Int(size) - 1
    while candidate >= smallest and candidate >= 1
        fitted = registry.getFont(family, candidate, false, false)
        if fitted = invalid then return { error: "Native raster font creation failed" }
        if textRunFits(fitted, commands) then exit while
        candidate = candidate - 1
    end while
    lowered = font.getAscent() - fitted.getAscent()
    moved = []
    for each draw in commands
        moved.push({ text: draw.text, x: draw.x, y: draw.y + lowered })
    end for
    return { font: fitted, commands: moved }
end function

function textRunFits(font as object, commands as object) as boolean
    for each draw in commands
        if draw.width <> invalid
            if font.getOneLineWidth(draw.text, 100000) > draw.width + 0.5 then return false
        end if
    end for
    return true
end function

' Draws a prepared run. Returns {} or { error }.
function drawTextRun(bitmap as object, textRun as object, color as integer) as object
    for each draw in textRun.commands
        if not bitmap.drawText(draw.text, Int(draw.x + 0.5), Int(draw.y + 0.5), color, textRun.font) then return { error: "Native text drawing failed" }
    end for
    return {}
end function

' Send the bitmap as RGBA with native calls only; JS reads the alpha channel.
' Extracting alpha in BrightScript is far slower than sending four times the
' bytes: a regex over the hex text of a 764x58 mask took 74 s on a Roku Ultra,
' past the 20 s request deadline, while this readback takes milliseconds.
function isShadow(shadow as dynamic) as boolean
    if type(shadow) <> "roAssociativeArray" or GetInterface(shadow.color, "ifInt") = invalid then return false
    if not isNumber(shadow.x) or not isNumber(shadow.y) or not isNumber(shadow.radius) then return false
    return shadow.radius >= 0 and shadow.radius <= 256 and Abs(shadow.x) <= 2048 and Abs(shadow.y) <= 2048
end function

' Draws a run's glyphs in the shadow colour at the shadow offset on their own
' layer, blurs the layer, and draws it onto the canvas. The blur approximates a
' Gaussian of sigma = radius / 2 (the JavaScript mask path's kernel) with a chain
' of smoothly scaled halvings and doublings, all native: a 1080x388 title takes
' about 0.25 s on a Roku Ultra, where blurring it in JavaScript took 24 s.
function drawTextShadow(canvas as object, prepared as object, shadow as object) as object
    clear = shadow.color and &hFFFFFF00
    layer = CreateObject("roBitmap", { width: canvas.width, height: canvas.height, alphaEnable: true })
    if layer = invalid then return { error: "Native text shadow allocation failed" }
    layer.clear(clear)
    for each command in prepared.commands
        if not layer.drawText(command.text, Int(command.x + shadow.x + 0.5), Int(command.y + shadow.y + 0.5), shadow.color, prepared.font) then return { error: "Native text shadow drawing failed" }
    end for
    layer.finish()
    sigma = shadow.radius / 2
    levels = 0
    while levels < 6 and 2 ^ (levels + 1) <= sigma * 1.25
        levels = levels + 1
    end while
    chain = [{ bitmap: layer, w: canvas.width, h: canvas.height }]
    for level = 1 to levels
        upper = chain[chain.count() - 1]
        w = Int((upper.w + 1) / 2)
        h = Int((upper.h + 1) / 2)
        lower = CreateObject("roBitmap", { width: w, height: h, alphaEnable: true })
        if lower = invalid then return { error: "Native text shadow allocation failed" }
        lower.clear(clear)
        if not scaleSmoothly(lower, upper, w / upper.w, h / upper.h) then return { error: "Native text shadow scaling failed" }
        chain.push({ bitmap: lower, w: w, h: h })
    end for
    for level = chain.count() - 1 to 1 step -1
        upper = chain[level - 1]
        upper.bitmap.clear(clear)
        if not scaleSmoothly(upper.bitmap, chain[level], upper.w / chain[level].w, upper.h / chain[level].h) then return { error: "Native text shadow scaling failed" }
    end for
    if not canvas.bitmap.drawObject(0, 0, layer) then return { error: "Native text shadow composition failed" }
    return {}
end function

' Draws source (a { bitmap, w, h } entry) onto target with bilinear filtering.
function scaleSmoothly(target as object, source as object, scaleX as float, scaleY as float) as boolean
    region = CreateObject("roRegion", source.bitmap, 0, 0, source.w, source.h)
    if region = invalid then return false
    region.setScaleMode(1)
    if not target.drawScaledObject(0, 0, scaleX, scaleY, region) then return false
    target.finish()
    return true
end function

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
    if bytes = invalid then return { error: "Native text asset buffer is unavailable" }
    bytes.fromBase64String(request.data)
    if not bytes.writeFile(path) then return { error: "Native text asset write failed" }
    return { uri: path }
end function

' Only files written by this transport in its own directory can be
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
