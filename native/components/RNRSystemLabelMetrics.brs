' Measure the same named font as the visible Label without using an SDK Font handle.
sub onRequest(event as object)
    answer = { ok: false, error: "Invalid system font measurement" }
    try
        request = ParseJson(event.getData())
        if type(request) = "roAssociativeArray" and type(request.labels) = "roArray" and request.labels.count() <= 32
            probe = m.top.createChild("Label")
            probe.opacity = 0
            probe.wrap = false
            sizes = []
            for each item in request.labels
                size = invalid
                if type(item) = "roAssociativeArray" and GetInterface(item.font, "ifString") <> invalid and GetInterface(item.text, "ifString") <> invalid
                    if item.font.Left(5) = "font:" and item.text.Len() <= 8192
                        probe.font = item.font
                        probe.text = "Mg"
                        height = probe.boundingRect().height
                        width = 0
                        for each line in item.text.Split(Chr(10))
                            probe.text = line
                            natural = probe.boundingRect().width
                            if natural > width then width = natural
                        end for
                        size = { width: width, height: height }
                    end if
                end if
                sizes.push(size)
            end for
            answer = { ok: true, value: sizes }
        end if
    catch failure
        answer = { ok: false, error: "The native Label could not measure its font" }
    end try
    m.top.reply = FormatJson(answer)
end sub
