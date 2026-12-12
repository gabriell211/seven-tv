sub init()
    m.top.functionName = "request"
end sub

sub request()
    origin = m.top.origin
    op = m.top.operation
    provider = Left(op, 9) = "provider-"
    transfer = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    transfer.SetMessagePort(port)
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.EnablePeerVerification(true)
    transfer.EnableHostVerification(true)
    transfer.AddHeader("Accept", "application/json")
    transfer.AddHeader("User-Agent", "SevenTV Roku")
    transfer.AddHeader("Origin", origin)
    getRequest = false
    body = "{}"
    if op = "readiness"
        route = "/api/auth/readiness"
        getRequest = true
    else if op = "start"
        route = "/api/pairing/start"
    else if op = "poll"
        route = "/api/pairing/poll"
        body = FormatJson({secret: m.top.secret})
    else if op = "catalog"
        route = "/api/catalog"
        getRequest = true
    else if op = "provider-login"
        route = "/api/provider/login"
        body = FormatJson({username: m.top.username, password: m.top.password})
    else if op = "provider-catalog"
        route = "/api/provider/catalog?kind=" + transfer.Escape(m.top.kind) + "&category=" + transfer.Escape(m.top.category) + "&query=" + transfer.Escape(m.top.query) + "&series=" + transfer.Escape(m.top.series) + "&cursor=" + transfer.Escape(m.top.cursor) + "&collection=" + transfer.Escape(m.top.collection) + "&groups=1&counts=1"
        getRequest = true
    else if op = "provider-info" or op = "provider-save"
        uuid = CreateObject("roRegex", "^[a-f0-9-]{36}$", "")
        if not uuid.IsMatch(m.top.selectedId)
            m.top.result = {status: 400}
            return
        end if
        if op = "provider-info"
            route = "/api/provider/items/" + m.top.selectedId + "/info"
            getRequest = true
        else
            route = "/api/provider/items/" + m.top.selectedId + "/save"
            body = FormatJson({collection: m.top.saveCollection, enabled: m.top.enabled})
        end if
    else if op = "provider-play"
        uuid = CreateObject("roRegex", "^[a-f0-9-]{36}$", "")
        if not uuid.IsMatch(m.top.selectedId)
            m.top.result = {status: 400}
            return
        end if
        route = "/api/provider/items/" + m.top.selectedId + "/play"
    else if op = "provider-stop"
        valid = CreateObject("roRegex", "^/api/provider/streams/[a-f0-9-]{36}/stop$", "")
        if not valid.IsMatch(m.top.stopPath)
            m.top.result = {status: 400}
            return
        end if
        route = m.top.stopPath
    else if op = "provider-logout"
        route = "/api/provider/logout"
    else
        m.top.result = {status: 400}
        return
    end if
    transfer.SetUrl(origin + route)
    if provider
        transfer.AddHeader("Cookie", "__Host-seven_tv_provider=" + m.top.token)
    else if op = "catalog"
        transfer.AddHeader("Cookie", "__Host-seven_tv=" + m.top.token)
    end if
    if getRequest
        started = transfer.AsyncGetToString()
    else
        transfer.AddHeader("Content-Type", "application/json")
        started = transfer.AsyncPostFromString(body)
    end if
    body = ""
    m.top.username = ""
    m.top.password = ""
    if not started
        m.top.result = {status: 0}
        return
    end if
    event = wait(45000, port)
    if type(event) <> "roUrlEvent"
        transfer.AsyncCancel()
        m.top.result = {status: 0}
        return
    end if
    token = ""
    if op = "provider-login"
        cookiePattern = CreateObject("roRegex", "^__Host-seven_tv_provider=([a-f0-9]{64})(;|$)", "")
        headers = event.GetResponseHeadersArray()
        if headers = invalid then headers = []
        for each header in headers
            for each name in header
                if LCase(name) = "set-cookie"
                    matched = cookiePattern.Match(header[name])
                    if matched.Count() > 1 then token = matched[1]
                end if
            end for
        end for
    end if
    data = ParseJson(event.GetString())
    m.top.result = {status: event.GetResponseCode(), data: data, token: token}
end sub
