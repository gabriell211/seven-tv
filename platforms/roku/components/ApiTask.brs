sub init()
    m.top.functionName = "request"
end sub

sub request()
    origin = m.top.origin
    op = m.top.operation
    provider = Left(op, 9) = "provider-"
    authenticating = op = "provider-login" or op = "provider-link"
    if not validProviderSessionOrigin(origin)
        m.top.result = {status: 400}
        return
    end if
    token = m.top.token
    if op = "provider-session"
        token = readProviderSession(origin)
        if token = ""
            m.top.result = {status: 204}
            return
        end if
    else if op = "provider-logout"
        ' Forget locally even if the TV loses its connection during logout.
        if token = "" then token = readProviderSession(origin)
        forgetProviderSession()
    end if
    if provider and not authenticating and not validProviderSessionToken(token)
        m.top.result = {status: 401}
        return
    end if
    transfer = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    transfer.SetMessagePort(port)
    transfer.RetainBodyOnError(true)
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
    else if op = "provider-link"
        digits = normalizeRokuCode(m.top.secret)
        m.top.secret = ""
        if digits = ""
            m.top.result = {status:422}
            return
        end if
        route = "/api/provider/roku/claim"
        body = FormatJson({code:digits})
        digits = ""
    else if op = "provider-login"
        route = "/api/provider/login"
        body = loginBody(m.top.username, m.top.password, m.top.sourceId)
        if body = ""
            m.top.result = {status: 400}
            return
        end if
    else if op = "provider-session" or op = "provider-state"
        route = "/api/provider/me"
        getRequest = true
    else if op = "provider-home"
        route = "/api/provider/home"
        getRequest = true
    else if op = "provider-catalog"
        route = "/api/provider/catalog?kind=" + transfer.Escape(m.top.kind) + "&category=" + transfer.Escape(m.top.category) + "&query=" + transfer.Escape(m.top.query) + "&series=" + transfer.Escape(m.top.series) + "&cursor=" + transfer.Escape(m.top.cursor) + "&collection=" + transfer.Escape(m.top.collection) + "&groups=1&counts=1&groupSeries=1"
        getRequest = true
    else if op = "provider-info" or op = "provider-save" or op = "provider-play" or op = "provider-compat" or op = "provider-episodes" or op = "provider-progress" or op = "provider-guide"
        if not validItemId(m.top.selectedId)
            m.top.result = {status: 400}
            return
        end if
        item = "/api/provider/items/" + m.top.selectedId
        if op = "provider-info" or op = "provider-guide"
            route = item + "/info"
            if op = "provider-guide" then route = item + "/epg"
            getRequest = true
        else if op = "provider-episodes"
            route = item + "/episodes?season=" + transfer.Escape(m.top.season) + "&cursor=" + transfer.Escape(m.top.cursor)
            getRequest = true
        else if op = "provider-save"
            route = item + "/save"
            body = FormatJson({collection: m.top.saveCollection, enabled: m.top.enabled})
        else if op = "provider-progress"
            route = item + "/progress"
            body = FormatJson({position: m.top.position, duration: m.top.duration, completed: m.top.completed})
        else
            route = item + "/play"
            if op = "provider-compat"
                if not validAttempt(m.top.attempt)
                    m.top.result = {status: 400}
                    return
                end if
                route = route + "?mode=tv&attempt=" + m.top.attempt
            end if
        end if
    else if op = "provider-stop"
        valid = CreateObject("roRegex", "^/api/provider/streams/[a-f0-9-]{36}/stop$", "")
        if not valid.IsMatch(m.top.stopPath)
            m.top.result = {status: 400}
            return
        end if
        route = m.top.stopPath
    else if op = "provider-stream-status"
        if not validItemId(m.top.selectedId)
            m.top.result = {status: 400}
            return
        end if
        route = "/api/provider/streams/" + m.top.selectedId + "/status"
        getRequest = true
    else if op = "provider-logout"
        route = "/api/provider/logout"
    else
        m.top.result = {status: 400}
        return
    end if
    transfer.SetUrl(origin + route)
    if authenticating then transfer.AddHeader("X-Seven-TV-Login", "1")
    if provider and not authenticating
        transfer.AddHeader("Cookie", "__Host-seven_tv_provider=" + token)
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
    timeout = 45000
    if op = "provider-progress" then timeout = 5000
    if op = "provider-login" then timeout = 100000
    if op = "provider-play" or op = "provider-compat" then timeout = 65000
    if op = "readiness" or op = "provider-session" or op = "provider-logout" then timeout = 10000
    event = wait(timeout, port)
    if type(event) <> "roUrlEvent"
        transfer.AsyncCancel()
        m.top.result = {status: 0}
        return
    end if
    status = event.GetResponseCode()
    if status = 401 and provider and not authenticating and op <> "provider-progress" and op <> "provider-info" and op <> "provider-guide"
        forgetProviderSession()
    end if
    if op <> "provider-session" or status <> 200 then token = ""
    if authenticating and status = 200
        token = providerCookieFromHeaders(event.GetResponseHeadersArray())
        if token = "" then token = providerCookieFromHeaders([event.GetResponseHeaders()])
    end if
    data = ParseJson(event.GetString())
    if type(data) <> "roAssociativeArray" then data = invalid
    if authenticating and status = 200 and data <> invalid and data.ok = true and validProviderSessionToken(token)
        if not persistProviderSession(origin, token) then forgetProviderSession()
    end if
    m.top.result = {status: status, data: data, token: token}
end sub
