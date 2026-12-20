sub init()
    m.menu = m.top.findNode("menu")
    initLibrary()
    m.heading = m.top.findNode("heading")
    m.description = m.top.findNode("description")
    m.status = m.top.findNode("status")
    m.video = m.top.findNode("video")
    m.errorArt = m.top.findNode("errorArt")
    m.errorRetry = ""
    initVideoLoader()
    m.playbackAlert = m.top.findNode("playbackAlert")
    m.retryVideoTimer = m.top.findNode("retryVideoTimer")
    m.retryVideoTimer.ObserveField("fire", "retryVideoSource")
    m.retrySource = invalid
    m.nextHint = m.top.findNode("nextHint")
    m.upNextClock = m.top.findNode("upNextClock")
    m.upNextClock.ObserveField("fire", "updateUpNext")
    m.nextHintTimer = m.top.findNode("nextHintTimer")
    m.nextHintTimer.ObserveField("fire", "hideNextHint")
    m.nextHeld = false
    m.timer = m.top.findNode("pollTimer")
    m.retry = ""
    m.ready = false
    m.videoDeadline = m.top.findNode("videoDeadline")
    m.videoDeadline.ObserveField("fire", "onVideoDeadline")
    m.progressTimer = m.top.findNode("progressTimer")
    m.progressTimer.ObserveField("fire", "writeProgress")
    m.timer.ObserveField("fire", "poll")
    m.menu.ObserveField("itemSelected", "selectItem")
    m.video.ObserveField("state", "videoState")
    m.token = ""
    m.provider = false
    m.secret = ""
    m.busy = false
    m.polls = 0
    m.items = []
    config = ParseJson(ReadAsciiFile("pkg:/config.json"))
    if config = invalid
        m.status.text = "Configuração indisponível."
        return
    end if
    initLaunch(config)
    m.origin = config.origin
    if m.origin = invalid or m.origin = ""
        m.status.text = "Endereço oficial ainda não configurado nesta versão."
        return
    end if
    if Left(m.origin, 8) <> "https://"
        m.status.text = "Endereço inválido."
        return
    end if
    m.menu.visible = false
    m.top.SetFocus(true)
    startRequest("readiness")
end sub

sub showErrorArt(kind as String, retry = "" as String)
    m.errorRetry = retry
    if kind = "network" then m.errorArt.uri = "pkg:/images/error-network.jpg"
    if kind = "live" then m.errorArt.uri = "pkg:/images/error-channel.jpg"
    if kind = "movies" then m.errorArt.uri = "pkg:/images/error-movie.jpg"
    if kind = "series" then m.errorArt.uri = "pkg:/images/error-episode.jpg"
    if m.liveInline = true and kind = "live" and not m.liveFullscreen
        m.errorArt.translation = [750, 195]
        m.errorArt.width = 475
        m.errorArt.height = 267
    else
        m.errorArt.translation = [0, 0]
        m.errorArt.width = 1280
        m.errorArt.height = 720
    end if
    m.errorArt.visible = true
end sub

sub hideErrorArt()
    m.errorArt.visible = false
    m.errorRetry = ""
end sub

sub showActions()
    content = CreateObject("roSGNode", "ContentNode")
    item = content.CreateChild("ContentNode")
    item.title = "Gerar novo código"
    m.menu.content = content
    m.items = []
    m.menu.SetFocus(true)
end sub

sub startRequest(operation as String)
    if m.busy then return
    m.busy = true
    m.operation = operation
    if m.provider and operation <> "provider-state" then cancelDetails()
    m.task = CreateObject("roSGNode", "ApiTask")
    m.task.origin = m.origin
    m.task.operation = operation
    m.task.secret = m.secret
    m.task.token = m.token
    if m.provider
        if operation = "provider-link"
            m.task.secret = m.rokucode
            m.rokucode = ""
        else if operation = "provider-login"
            m.task.username = m.username
            m.task.password = m.password
            m.task.sourceId = m.sourceId
            m.username = ""
            m.password = ""
        end if
        if operation = "provider-episodes" then m.task.selectedId = m.folderId
        m.task.season = m.season
        m.task.attempt = m.attempt
        m.task.kind = m.kind
        m.task.category = m.category
        m.task.query = m.query
        m.task.series = m.series
        m.task.cursor = m.cursor
        if operation = "provider-episodes" and m.playFirst
            if m.activeLink <> invalid
                m.task.selectedId = m.activeLink.id
            else
                m.task.selectedId = m.selected.id
            end if
            m.task.cursor = ""
            m.task.season = "1"
            if m.firstAvailable then m.task.season = ""
        end if
        if operation <> "provider-episodes" then m.task.selectedId = m.selectedId
        m.task.stopPath = m.stopPath
        m.task.collection = m.collection
        m.task.enabled = m.saveEnabled
        m.task.saveCollection = m.saveCollection
    end if
    m.task.ObserveField("result", "requestFinished")
    m.task.control = "RUN"
end sub

sub retryLater(operation as String)
    m.retry = operation
    m.timer.control = "start"
end sub

sub poll()
    if m.retry <> ""
        if m.busy or m.video.visible or m.top.dialog <> invalid or m.expanded or m.playbackAlert.visible or m.retrySource <> invalid
            m.timer.control = "start"
            return
        end if
        action = m.retry
        m.retry = ""
        startRequest(action)
        return
    end if
    if m.provider then return
    if m.secret = "" or m.busy then return
    if m.polls >= 120
        m.secret = ""
        m.status.text = "Código expirado. Gere outro."
        return
    end if
    m.polls = m.polls + 1
    startRequest("poll")
end sub

sub requestFinished()
    result = m.task.result
    operation = m.operation
    m.busy = false
    m.task.UnobserveField("result")
    m.task = invalid
    if operation = "readiness"
        mode = readyMode(result)
        if result.status <= 0 then showErrorArt("network", "readiness")
        if mode = "retry" or (m.storeBuild and mode <> "provider")
            m.status.text = "Sem conexão. Vamos tentar novamente."
            retryLater("readiness")
            return
        end if
        m.ready = true
        hideErrorArt()
        m.status.text = ""
        if mode = "provider"
            m.provider = true
            m.sources = loginOptions(result.data.providerSources)
            m.canLinkRoku = result.data.providerRokuLink = true
            providerInit(false)
            m.menu.visible = false
            m.top.findNode("subscriptionContact").visible = false
            startRequest("provider-session")
            return
        end if
        m.menu.visible = true
        m.heading.text = "Ativar televisão"
        m.description.text = "Abra " + m.origin + "/ativar.html no celular e confirme o código da sua TV."
        showActions()
        startRequest("start")
        return
    end if
    if m.provider
        if m.sessionExpired
            forgetProviderSession()
            providerInit()
            return
        end if
        providerResult(result, operation)
        ' Never dispatch a launch/search/result before releasing a queued HLS stop.
        if not m.busy and m.queuedStopPath <> ""
            m.stopPath = m.queuedStopPath
            m.queuedStopPath = ""
            releaseStream()
            return
        end if
        if not m.busy and m.localStopPending then completeLiveStop({status: 200})
        dispatchLaunch()
        return
    end if
    if operation = "start"
        if result.status = 201 and result.data <> invalid
            m.secret = result.data.secret
            m.heading.text = "Código: " + result.data.code
            m.status.text = "Aguardando autorização. O código vale por 10 minutos."
            m.polls = 0
            m.timer.control = "start"
        else
            m.status.text = "Não foi possível gerar o código. Tente novamente."
        end if
    else if operation = "poll"
        if result.status = 200 and result.data <> invalid
            if result.data.state = "authorized"
                m.token = result.data.token
                m.secret = ""
                m.heading.text = "Seven TV"
                m.description.text = "Carregando biblioteca..."
                startRequest("catalog")
                return
            else if result.data.state = "expired"
                m.secret = ""
                m.status.text = "Código expirado. Gere outro."
                return
            end if
        end if
        if result.status = 429
            m.status.text = "Limite de consultas. Gere outro código mais tarde."
            m.secret = ""
            return
        end if
        m.timer.control = "start"
    else if operation = "catalog"
        if result.status <= 0 then showErrorArt("network", "catalog")
        if result.status = 200 then hideErrorArt()
        if result.status = 200 and result.data <> invalid
            showCatalog(result.data)
        else
            m.status.text = "Biblioteca indisponível. Confira sua assinatura."
            showCatalog({items: []})
            if result.status = 401
                m.token = ""
                m.heading.text = "Ativar televisão"
                showActions()
            end if
        end if
    end if
end sub

sub showCatalog(data as Object)
    m.heading.text = "Biblioteca"
    m.description.text = "Selecione um canal ou filme disponível."
    content = CreateObject("roSGNode", "ContentNode")
    m.items = []
    for each entry in data.items
        if entry.playable = true and entry.has_seasons <> true
            item = content.CreateChild("ContentNode")
            item.title = entry.title
            m.items.Push(entry)
        end if
    end for
    refresh = content.CreateChild("ContentNode")
    refresh.title = "Atualizar biblioteca"
    m.menu.content = content
    m.menu.SetFocus(true)
    if m.items.Count() = 0 then m.status.text = "Nenhum título disponível para reprodução."
    if m.items.Count() > 0 then m.status.text = "Primeira página de títulos disponíveis."
end sub

sub selectItem()
    if m.busy or not m.ready then return
    if m.provider
        providerSelect()
        return
    end if
    if m.token = ""
        m.timer.control = "stop"
        m.secret = ""
        startRequest("start")
        return
    end if
    index = m.menu.itemSelected
    if index >= m.items.Count()
        startRequest("catalog")
        return
    end if
    entry = m.items[index]
    uuid = CreateObject("roRegex", "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", "")
    if not uuid.IsMatch(entry.id) then return
    content = CreateObject("roSGNode", "ContentNode")
    if entry.kind = "live"
        content.url = m.origin + "/api/live/" + entry.id + "/index.m3u8"
        content.streamFormat = "hls"
    else
        content.url = m.origin + "/api/playback/" + entry.id + "/media"
        content.streamFormat = "mp4"
    end if
    m.legacyKind = entry.kind
    hideErrorArt()
    content.title = entry.title
    content.HttpCertificatesFile = "common:/certs/ca-bundle.crt"
    content.HttpCookies = ["dom=" + Mid(m.origin, 9) + ";path=/;name=__Host-seven_tv;val=" + m.token + ";"]
    m.video.content = content
    m.video.visible = true
    m.video.SetFocus(true)
    m.video.control = "play"
end sub

sub initVideoLoader()
    m.videoLoader = m.top.findNode("videoLoader")
    m.loaderShade = m.top.findNode("loaderShade")
    m.loaderWindow = m.top.findNode("loaderWindow")
    m.loaderFrames = m.top.findNode("loaderFrames")
    m.loaderClock = m.top.findNode("loaderClock")
    m.loaderClock.ObserveField("fire", "advanceWater")
    if m.video.retrievingBar <> invalid then m.video.retrievingBar.visible = false
    if m.video.bufferingBar <> invalid then m.video.bufferingBar.visible = false
end sub

sub showVideoLoader(visible as Boolean)
    if visible
        if m.liveInline and not m.liveFullscreen
            m.videoLoader.translation = [750, 195]
            m.loaderShade.width = 475
            m.loaderShade.height = 267
            m.loaderWindow.translation = [190, 85]
        else
            m.videoLoader.translation = [0, 0]
            m.loaderShade.width = 1280
            m.loaderShade.height = 720
            m.loaderWindow.translation = [592, 312]
        end if
    end if
    if m.videoLoader.visible = visible then return
    m.videoLoader.visible = visible
    if visible
        m.loaderFrame = 0
        m.loaderFrames.translation = [0, 0]
        m.loaderClock.control = "start"
    else
        m.loaderClock.control = "stop"
    end if
end sub

sub advanceWater()
    if not m.videoLoader.visible then return
    ' One texture, eight columns and six rows. Only the clipped region changes.
    m.loaderFrame = (m.loaderFrame + 1) mod 48
    m.loaderFrames.translation = [-96 * (m.loaderFrame mod 8), -96 * Int(m.loaderFrame / 8)]
end sub

sub videoState()
    if not m.video.visible then return
    if m.video.state = "buffering" then showVideoLoader(true)
    if m.video.state = "playing" or m.video.state = "paused" then showVideoLoader(false)
    if m.provider
        providerVideoState()
    else if m.video.state = "finished" or m.video.state = "error"
        state = m.video.state
        stopVideo()
        if state = "error" then showErrorArt(m.legacyKind)
    end if
end sub

sub stopVideo()
    showVideoLoader(false)
    if m.provider
        endPlayback(false)
    else
        m.video.visible = false
        m.video.control = "stop"
        m.video.content = invalid
        m.menu.SetFocus(true)
    end if
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if key = "down" and not press then m.nextHeld = false
    if m.errorArt.visible and press and not m.playbackAlert.visible
        if key = "back"
            hideErrorArt()
            if m.provider then focusCatalog() else m.menu.SetFocus(true)
            return true
        end if
        if LCase(key) = "ok" and m.errorRetry <> ""
            action = m.errorRetry
            hideErrorArt()
            if not m.busy then startRequest(action)
            return true
        end if
    end if
    if not press then return false
    if key = "down" and m.nextHeld then return true
    if m.provider and m.playbackAlert.visible then return playbackAlertKey(key)
    if m.provider and m.retrySource <> invalid
        if key = "back" then cancelVideoRetry()
        return true
    end if
    if m.video.visible
        if m.provider and m.liveInline
            if m.liveFullscreen
                if key = "back"
                    leaveLiveFullscreen()
                    return true
                end if
                return false
            end if
            if key = "play"
                toggleLivePlayback()
                return true
            end if
            return libraryKey(key)
        end if
        if key = "down" and m.provider and m.nextEpisode <> invalid and not m.busy
            m.nextHeld = true
            advanceEpisode(false)
            return true
        end if
        if key <> "back" then return false
        stopVideo()
        return true
    end if
    if m.provider and m.top.findNode("library").visible then return libraryKey(key)
    return false
end function
