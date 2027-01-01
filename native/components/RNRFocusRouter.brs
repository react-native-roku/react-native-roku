' The render-thread half of the focus engine (src/react-native/root/focusEngine.ts
' describes the table and why it is published). This component replaces the SDK
' KeyHandler as the root of the host: it receives every remote key, moves focus
' by itself when the table has a prepared target for the focused node, and sends
' every key on to JavaScript through keyEvent, annotated with what it did.
'
' SceneGraph facts this relies on:
'  * A key press goes to onKeyEvent of the focused node first and then of each
'    ancestor, up to the Scene, until one returns true. This component is an
'    ancestor of every node the host creates, so it sees each key a focused
'    control did not handle. Returning true ends the bubbling, as KeyHandler does
'    with handleAllKeys.
'  * onKeyEvent runs on the render thread. JavaScript runs elsewhere, so a long
'    JavaScript commit does not delay anything here.
'  * node.setFocus(true) takes effect at once on this thread: hasFocus() answers
'    for it in the same function, and the focusedChild fields of the nodes that
'    lost and gained focus change, which is what JavaScript's focus observers
'    report. Their reports and keyEvent reach JavaScript in the order the fields
'    change, but JavaScript does not rely on that order.
'  * A key held down arrives as repeated presses (press = true).

sub init()
    m.directions = { up: 0, down: 1, left: 2, right: 3 }
    ' Placement id -> { dirs: [up, down, left, right], gain, lose }. Invalid until
    ' the first table arrives, and keys then reach JavaScript as plain keys.
    m.nodes = invalid
    m.scrollPositions = {}
    m.found = {}
    m.generation = 0
    m.acknowledged = 0
    ' Moves this component made, and arrow presses it left to JavaScript.
    m.sequence = 0
    m.forwarded = 0
    ' The JavaScript session whose table this is. The app can be reloaded inside
    ' the same host (after an error view's Reload); this component then outlives
    ' the session that filled it, and starts afresh when it hears a new one.
    m.session = ""
    m.selectserial = 0
    m.selectClock = invalid
    m.sceneObserved = false
    ' Keys reach this component only while focus is inside it. When the focused
    ' node leaves the tree (a screen or an error view is replaced) or focus
    ' falls to the Scene, nothing would receive remote keys again, so take
    ' focus back; the next direction key then reaches JavaScript, which
    ' recovers a target. A system dialog (the keyboard) holds focus outside
    ' legitimately and is left alone, and focus is taken back when it closes
    ' if the node that had focus before it is gone.
    m.top.observeFieldScoped("focusedChild", "onFocusedChild")
end sub

' focusedChild changes whenever focus enters, moves within or leaves this node.
' Taking focus puts it in the chain, so this does not repeat: the change it
' causes finds the router in the chain and returns.
sub onFocusedChild()
    retakeFocus()
end sub

sub onDialogChanged()
    retakeFocus()
end sub

sub retakeFocus()
    if m.top.isInFocusChain() then return
    scene = m.top.getScene()
    if scene = invalid then return
    if not m.sceneObserved
        ' The Scene is not known in init, before this node is attached.
        m.sceneObserved = true
        scene.observeFieldScoped("dialog", "onDialogChanged")
    end if
    if scene.dialog <> invalid then return
    m.top.setFocus(true)
end sub

sub onFocusTable(event as object)
    table = ParseJson(event.getData())
    if type(table) <> "roAssociativeArray" then return
    session = table.ses
    if session = invalid then session = ""
    if session <> m.session then resetSession(session)
    if table.full = true or m.nodes = invalid
        m.nodes = {}
        ' A new table can reuse IDs from a retired screen. A detached node
        ' still reports its owning Scene, so that cannot invalidate this cache.
        m.found = {}
    else if table.resetCache = true
        ' A commit can replace a card or just its ring under the same ID.
        ' Forget both before applying any focus repair below.
        m.found = {}
    end if
    ' A newly prepared table carries JS scroll positions in its entries.
    ' Keep later native moves on top of a table that has not heard of them yet.
    if table.full = true or (table.prepared = true and table.seq >= m.sequence) then m.scrollPositions = {}
    ' These keys ignore case. An ID that changed only its case is dropped under the
    ' old spelling and added under the new one, so the drops must come first.
    if table.drop <> invalid
        for each id in table.drop
            m.nodes.delete(id)
            m.found.delete(id)
        end for
    end if
    for each id in table.nodes
        m.nodes[id] = table.nodes[id]
    end for
    ' A retained control can point to a new neighbor without changing paint.
    if table.routes <> invalid
        for each id in table.routes
            entry = m.nodes[id]
            if entry <> invalid then entry.dirs = table.routes[id]
        end for
    end if
    m.generation = table.gen
    m.acknowledged = table.ack
    ' A commit JavaScript made before it saw this component's latest move paints
    ' the older focus. Its table follows that commit, so put the focus the
    ' device really has back on top of it.
    if table.seq < m.sequence
        current = focusedLeaf()
        if current <> invalid and current.id <> table.focus
            applyWrites(table.focus, "lose")
            applyWrites(current.id, "gain")
        end if
    end if
end sub

' A new session's counters start at zero, as its JavaScript's do, and nothing of
' the old table or the moves and presses counted for it applies to the new one.
sub resetSession(session as string)
    m.session = session
    m.nodes = invalid
    m.found = {}
    m.generation = 0
    m.acknowledged = 0
    m.sequence = 0
    m.forwarded = 0
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    event = { "key": key, "press": press }
    if m.top.performanceTrace then event["tracekeyat"] = traceMilliseconds()
    if key = "OK" or key = "enter" then timeSelect(event, press)
    if m.nodes <> invalid
        event["session"] = m.session
        event["generation"] = m.generation
        index = m.directions[key]
        if press and index <> invalid then routeArrow(event, index)
    end if
    m.top.keyEvent = event
    return true
end function

function traceMilliseconds() as double
    if m.traceClock = invalid then m.traceClock = CreateObject("roDateTime")
    m.traceClock.mark()
    return m.traceClock.asSeconds() * 1000# + m.traceClock.getMilliseconds()
end function

' JavaScript can be busy after a tap has already ended on the render thread.
' Measure Select here and confirm a pending timer only for its original press.
sub timeSelect(event as object, press as boolean)
    if m.selectClock = invalid
        if not press then return
        m.selectClock = CreateObject("roTimespan")
        if m.selectClock = invalid then return
        m.selectserial = m.selectserial + 1
        m.selectClock.mark()
    end if
    event["selectserial"] = m.selectserial
    event["heldms"] = m.selectClock.totalMilliseconds()
    if not press then m.selectClock = invalid
end sub

sub onSelectHoldCheck(event as object)
    if m.selectClock = invalid or event.getData() <> m.selectserial then return
    m.top.keyEvent = { confirmedselect: m.selectserial, heldms: m.selectClock.totalMilliseconds() }
end sub

' Moves focus when a prepared target exists and JavaScript is not still deciding
' an earlier key; otherwise counts the press for JavaScript, which decides.
sub routeArrow(event as object, index as integer)
    current = focusedLeaf()
    if current <> invalid and m.forwarded <= m.acknowledged
        entry = m.nodes[current.id]
        if entry <> invalid
            targetId = entry.dirs[index]
            if targetId <> ""
                target = nodeFor(targetId)
                if target <> invalid
                    if event.tracekeyat <> invalid then event["tracefocusissued"] = traceMilliseconds()
                    target.setFocus(true)
                    if target.hasFocus()
                        if event.tracekeyat <> invalid then event["tracefocusacknowledged"] = traceMilliseconds()
                        m.sequence = m.sequence + 1
                        event["moved"] = true
                        event["focus"] = targetId
                        event["from"] = current.id
                        event["sequence"] = m.sequence
                        applyWrites(current.id, "lose")
                        applyWrites(targetId, "gain")
                        return
                    end if
                end if
            end if
        end if
    end if
    m.forwarded = m.forwarded + 1
    event["forwarded"] = m.forwarded
end sub

' The node that has focus, below this one.
function focusedLeaf() as dynamic
    leaf = m.top.focusedChild
    while leaf <> invalid
        child = leaf.focusedChild
        if child = invalid or child.isSameNode(leaf) then exit while
        leaf = child
    end while
    return leaf
end function

sub applyWrites(id as string, kind as string)
    entry = m.nodes[id]
    if entry = invalid or entry[kind] = invalid then return
    for each write in entry[kind]
        node = nodeFor(write.node)
        if node <> invalid
            window = write.scrollRange
            if window = invalid
                node.setFields(write.fields)
            else
                axis = window.axis
                coords = [window.origin[0], window.origin[1]]
                value = m.scrollPositions[write.node]
                if value = invalid then value = coords[axis]
                if value < window.min then value = window.min
                if value > window.max then value = window.max
                coords[axis] = value
                m.scrollPositions[write.node] = value
                node.setFields({ translation: coords })
            end if
        end if
    end for
end sub

' Reuse lookups within the current table. Full tables retire cached identities.
function nodeFor(id as string) as dynamic
    node = m.found[id]
    if node <> invalid
        ' Two mounted controls can trade IDs without any change to the table.
        if node.getScene() <> invalid and node.id = id then return node
        m.found.delete(id)
    end if
    node = m.top.findNode(id)
    if node <> invalid then m.found[id] = node
    return node
end function
