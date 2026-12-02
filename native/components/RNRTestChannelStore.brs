sub init()
    m.store = m.top.findNode("store")
    if m.store = invalid then return
    m.store.observeField("catalog", "catalogResult")
    m.store.observeField("purchases", "purchasesResult")
    m.store.observeField("orderStatus", "orderResult")
end sub

sub refuse(reason as string)
    m.top.reply = formatJson({ok: false, error: reason})
end sub

' The application must explicitly supply both a test manifest and the Roku fake XML.
' Never change fakeServer and never dispatch a command to a production store.
sub submit()
    req = parseJson(m.top.request)
    if type(req) <> "roAssociativeArray"
        refuse("Invalid Roku ChannelStore test request")
        return
    end if
    if GetInterface(req.op, "ifString") = invalid
        refuse("Missing ChannelStore test operation")
        return
    end if
    if m.store = invalid
        refuse("Roku ChannelStore test service is unavailable")
        return
    end if
    if m.store.fakeServer <> true
        refuse("Roku ChannelStore fake server is disabled")
        return
    end if
    fs = createObject("roFileSystem")
    if fs = invalid
        refuse("Roku ChannelStore tests require a file service")
        return
    end if
    for each file in ["rnr-test-store.json", "GetCatalog.xml", "GetPurchases.xml", "PlaceOrder.xml", "CheckOrder.xml"]
        if not fs.exists("pkg:/csfake/" + file)
            refuse("Roku ChannelStore test mode requires packaged fake-server fixtures")
            return
        end if
    end for
    cfg = parseJson(readAsciiFile("pkg:/csfake/rnr-test-store.json"))
    if type(cfg) <> "roAssociativeArray"
        refuse("Invalid Roku ChannelStore test manifest")
        return
    end if
    if cfg.testMode <> true or type(cfg.products) <> "roAssociativeArray"
        refuse("Roku ChannelStore test mode is disabled")
        return
    end if
    m.products = cfg.products
    m.operation = req.op
    if req.op = "catalog"
        m.store.command = "getCatalog"
    else if req.op = "restore"
        m.store.command = "getPurchases"
    else if req.op = "purchase"
        if type(req.sku) <> "String" and type(req.sku) <> "roString"
            refuse("Missing ChannelStore test SKU")
            return
        end if
        if not m.products.doesExist(req.sku)
            refuse("Unknown ChannelStore test SKU")
            return
        end if
        m.sku = req.sku
        order = createObject("roSGNode", "ContentNode")
        item = order.createChild("ContentNode")
        item.addFields({code: req.sku, qty: 1})
        m.store.order = order
        if m.store.fakeServer <> true
            refuse("Roku ChannelStore fake server is disabled")
            return
        end if
        m.store.command = "doOrder"
    else
        refuse("Unknown ChannelStore test operation")
    end if
end sub

sub catalogResult()
    if m.operation = "catalog" then emitResult(m.store.catalog)
end sub
sub purchasesResult()
    if m.operation = "restore" then emitResult(m.store.purchases)
end sub
sub orderResult()
    if m.operation = "purchase" then emitResult(m.store.orderStatus)
end sub

sub emitResult(result as dynamic)
    if result = invalid
        refuse("Roku ChannelStore returned an empty response")
        return
    end if
    if result.status <> invalid and result.status <> 1
        refuse("Roku ChannelStore test request was cancelled or rejected")
        return
    end if
    rows = []
    for i = 0 to result.getChildCount() - 1
        item = result.getChild(i)
        if item.code <> invalid and m.products.doesExist(item.code)
            row = {}
            for each key in ["code", "name", "description", "cost", "amount", "productType", "purchaseId", "purchaseDate", "expirationDate"]
                value = item[key]
                if value <> invalid then row[key] = value
            end for
            row.fixture = m.products[item.code]
            if m.operation <> "purchase" or item.code = m.sku
                rows.push(row)
            end if
        end if
    end for
    m.top.reply = formatJson({ok: true, value: rows})
end sub
