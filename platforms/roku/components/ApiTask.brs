sub init()
    m.top.functionName = "request"
end sub

sub request()
    origin = m.top.origin
    op = m.top.operation
    if op = "start"
        route = "/api/pairing/start"
    else if op = "poll"
        route = "/api/pairing/poll"
    else if op = "catalog"
        route = "/api/catalog"
    else
        m.top.result = { status: 400 }
        return
    end if
    transfer = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    transfer.SetMessagePort(port)
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.EnablePeerVerification(true)
    transfer.EnableHostVerification(true)
    transfer.SetUrl(origin + route)
    transfer.AddHeader("Accept", "application/json")
    transfer.AddHeader("User-Agent", "SevenTV Roku")
    if op = "catalog"
        transfer.AddHeader("Cookie", "__Host-seven_tv=" + m.top.token)
        started = transfer.AsyncGetToString()
    else
        transfer.AddHeader("Content-Type", "application/json")
        body = "{}"
        if op = "poll" then body = FormatJson({secret: m.top.secret})
        started = transfer.AsyncPostFromString(body)
    end if
    if not started
        m.top.result = {status: 0}
        return
    end if
    event = wait(15000, port)
    if type(event) <> "roUrlEvent"
        transfer.AsyncCancel()
        m.top.result = {status: 0}
        return
    end if
    data = ParseJson(event.GetString())
    m.top.result = {status: event.GetResponseCode(), data: data}
end sub