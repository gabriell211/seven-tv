sub playItem(item as Object, fromStart = false as Boolean, reconnect = false as Boolean)
    if item = invalid or m.busy then return
    if not validItemId(item.id) then return
    if m.video.visible and m.liveInline and item.kind = "live"
        queueLiveChannel(item)
        return
    end if
    stopLiveMonitoring()
    if not reconnect
        m.liveReconnects = 0
        m.resumeLiveFullscreen = false
    end if
    m.liveInline = item.kind = "live" and liveMode()
    m.liveFullscreen = false
    layoutLiveVideo(m.liveInline)
    m.playingItem = item
    m.fromStart = fromStart
    m.nextEpisode = invalid
    m.selectedId = item.id
    m.cancelPlay = false
    m.attempt = newAttempt()
    m.stopPath = ""
    m.converted = false
    m.started = false
    m.format = ""
    m.previousPosition = -1
    m.firstPosition = true
    m.retryAt = invalid
    m.videoAuthReady = false
    setNotice("")
    if m.liveInline
        m.top.findNode("liveTitle").text = item.title
        m.top.findNode("liveState").text = "Abrindo transmissão..."
        m.top.findNode("liveNow").text = ""
        m.top.findNode("liveNext").text = ""
    end if
    showVideoLoader(true)
    startRequest("provider-play")
end sub

sub playbackResult(result as Object, compatibility as Boolean)
    data = result.data
    if result.status <> 200 or not validPlayback(data, m.playingItem.id, compatibility) or mediaCookie(m.origin, m.token) = invalid
        showVideoLoader(false)
        if m.cancelPlay then return
        if result.status = 404 or result.status = 410
            loadPage()
            return
        end if
        message = playbackRequestNotice(result)
        print "Seven TV: início de reprodução recusado, HTTP "; safeErrorCode(result.status)
        setNotice(message)
        m.resumeLiveFullscreen = false
        if m.liveInline then m.top.findNode("liveState").text = message
        focusCatalog()
        return
    end if
    m.format = data.type
    if data.type = "hls"
        m.stopPath = data.stop
        if m.liveInline then m.liveStreamId = Mid(data.stop, Len("/api/provider/streams/") + 1, 36)
    end if
    if m.cancelPlay
        showVideoLoader(false)
        releaseStream()
        return
    end if
    m.nextEpisode = episodeAfter(m.playingItem, data.nextEpisode)
    content = playbackContent(data)
    if m.format = "mp4" and content.PlayStart <> invalid then m.previousPosition = content.PlayStart
    session = mediaHttp()
    m.videoAuthReady = session.confirmed
    m.video.SetHttpAgent(session.agent)
    m.video.content = content
    m.video.visible = true
    if m.liveInline and m.resumeLiveFullscreen
        m.resumeLiveFullscreen = false
        enterLiveFullscreen()
    end if
    showNextHint(false)
    if m.liveInline and not m.liveFullscreen
        m.channelList.SetFocus(true)
    else
        m.video.SetFocus(true)
    end if
    m.videoDeadline.control = "start"
    setNotice("")
    m.video.control = "play"
end sub

sub hideNextHint()
    m.nextHintTimer.control = "stop"
    m.nextHint.visible = false
end sub

sub showNextHint(temporary as Boolean)
    hideNextHint()
    if not m.video.visible or m.nextEpisode = invalid then return
    m.nextHint.visible = true
    if temporary then m.nextHintTimer.control = "start"
end sub

sub providerVideoState()
    state = m.video.state
    if state = "playing"
        if m.liveInline
            startLiveMonitoring()
            if m.liveStreamId = "" then m.top.findNode("liveState").text = "Em reprodução"
            renderLiveControls()
        end if
        if m.activeLink <> invalid
            m.activeLink = invalid
            launchComplete()
        end if
        showNextHint(true)
        m.started = true
        m.videoDeadline.control = "stop"
        if m.format = "mp4"
            m.progressTimer.duration = 20
            if m.firstPosition and m.playingItem.kind = "series" then m.progressTimer.duration = 1
            m.progressTimer.control = "start"
        end if
    else if state = "buffering"
        if m.liveInline then m.top.findNode("liveState").text = "Carregando transmissão..."
        showNextHint(false)
        if m.started then m.videoDeadline.control = "start"
    else if state = "paused"
        if m.liveInline
            m.top.findNode("liveState").text = "Pausado"
            renderLiveControls()
        end if
        showNextHint(false)
        m.videoDeadline.control = "stop"
        m.progressTimer.control = "stop"
        writeProgress()
    else if state = "error"
        playbackFailure()
    else if state = "finished"
        if m.liveInline then reconnectLive() else finishEpisode()
    end if
end sub

sub finishEpisode()
    if not m.started then m.nextEpisode = invalid
    advanceEpisode(true)
end sub

sub advanceEpisode(completed as Boolean)
    endPlayback(completed, true)
    ' MP4 has no stop request. HLS continues after the server releases the slot.
    if not m.busy then playSuccessor()
end sub

sub playSuccessor()
    episode = m.nextEpisode
    m.nextEpisode = invalid
    if episode = invalid or m.cancelPlay or m.pendingLink <> invalid
        showVideoLoader(false)
        return
    end if
    playItem(episode, true)
end sub

sub onVideoDeadline()
    if not m.video.visible or m.video.state = "paused" or m.video.state = "playing" then return
    if m.format = "mp4" and m.retryAt = invalid and m.playingItem.kind <> "live" and not m.busy
        ' A single retry keeps the bookmark before the HLS compatibility path.
        point = m.video.content.PlayStart
        if m.started and m.video.position >= 5 then point = m.video.position
        if point <> invalid and point >= 5
            m.retryAt = Int(point)
            detachVideo()
            showVideoLoader(true)
            startRequest("provider-play")
            return
        end if
    end if
    playbackFailure("timeout")
end sub

sub playbackFailure(reason = "player" as String)
    failure = videoFailureNotice(reason, m.video.errorCode, m.video.errorInfo, m.videoAuthReady)
    print "Seven TV: falha de vídeo, categoria "; failure.category; ", código "; failure.code
    if m.liveInline
        reconnectLive(false, failure.message)
        return
    end if
    if shouldConvert(m.format, m.started, m.converted, m.playingItem.kind = "live")
        ' The same attempt lets the server block a conversion after a provider denial.
        m.converted = true
        detachVideo()
        showVideoLoader(true)
        startRequest("provider-compat")
        return
    end if
    endPlayback(false)
    setNotice(failure.message)
end sub

function safeErrorCode(value as Dynamic) as Integer
    if GetInterface(value, "ifInt") = invalid then return 0
    if value < -999999 or value > 999999 then return 0
    return value
end function

function playbackRequestNotice(result as Object) as String
    code = ""
    if type(result.data) = "roAssociativeArray" and GetInterface(result.data.code, "ifString") <> invalid then code = result.data.code
    if code = "provider_denied" then return "A fonte recusou este título."
    if code = "play_busy" then return "Servidor ocupado. Tente mais tarde."
    if result.status = 429 then return "Aguarde antes de tentar novamente."
    if result.status = 503 then return "Servidor indisponível. Tente mais tarde."
    if result.status = 200 then return "Resposta de reprodução inválida."
    if result.status <= 0 then return "Não foi possível conectar ao servidor."
    return "Não foi possível iniciar este título (HTTP " + safeErrorCode(result.status).ToStr() + ")."
end function

function videoFailureNotice(reason as String, errorCode as Dynamic, info as Dynamic, authReady as Boolean) as Object
    code = safeErrorCode(errorCode)
    category = "player"
    if reason = "timeout"
        category = "timeout"
        code = 0
    else if type(info) = "roAssociativeArray"
        if info.category = "http" or info.category = "drm" or info.category = "mediaerror" or info.category = "mediaplayer"
            category = info.category
            detail = safeErrorCode(info.errcode)
            if category = "http" and (detail = 401 or detail = 403 or detail = 503)
                code = detail
            else if code = 0 or code = -1
                code = detail
            end if
        end if
    end if
    message = "Reprodução interrompida."
    if category = "timeout" then message = "Tempo limite de reprodução."
    if category = "http" then message = "Falha HTTP (cód. " + code.ToStr() + ")."
    if category = "http" and code = 401 then message = "Sessão de reprodução recusada (401)."
    if category = "http" and code = 403 then message = "Acesso à reprodução recusado (403)."
    if category = "http" and code = 503 then message = "Servidor indisponível (503)."
    if not authReady and reason <> "timeout" and category <> "http" then message = "Sessão de mídia não confirmada."
    if category = "player" or category = "mediaerror" or category = "mediaplayer" or category = "drm"
        if authReady and code <> 0 then message = message + " Código " + code.ToStr() + "."
    end if
    return {message: message + " Tente de novo.", category: category, code: code}
end function

sub detachVideo()
    hideNextHint()
    stopLiveMonitoring()
    m.videoDeadline.control = "stop"
    m.progressTimer.control = "stop"
    m.video.visible = false
    m.video.control = "stop"
    m.video.content = invalid
    m.video.SetHttpAgent(CreateObject("roHttpAgent"))
    m.liveInline = false
    m.liveFullscreen = false
    layoutLiveVideo(false)
    if liveMode() then showLiveSurface()
    focusCatalog()
end sub

sub releaseStream()
    if m.stopPath = "" then return
    if m.busy
        m.queuedStopPath = m.stopPath
        m.stopPath = ""
        return
    end if
    startRequest("provider-stop")
    m.stopPath = ""
end sub

sub endPlayback(completed as Boolean, advance = false as Boolean)
    if not advance then m.nextEpisode = invalid
    showVideoLoader(m.nextEpisode <> invalid)
    savePosition(completed)
    if not advance and m.showHome and m.progressTask <> invalid then m.refreshProgressHome = true
    detachVideo()
    releaseStream()
    if m.activeLink <> invalid
        m.activeLink = invalid
        if m.pendingLink = invalid then launchComplete()
    end if
end sub

sub writeProgress()
    savePosition(false)
end sub

sub savePosition(completed as Boolean)
    if m.format <> "mp4" or not m.started or m.playingItem.kind = "live" then return
    seconds = m.video.position
    duration = m.video.duration
    if not canSavePosition(seconds, duration) then return
    if not completed
        if seconds <= 0 or seconds = m.previousPosition then return
        if m.playingItem.kind <> "series" and seconds < 5 then return
        if m.firstPosition and seconds < m.previousPosition then return
    end if
    if m.firstPosition and m.video.state = "playing" and not completed
        m.progressTimer.control = "stop"
        m.progressTimer.duration = 20
        m.progressTimer.control = "start"
    end if
    m.firstPosition = false
    m.previousPosition = seconds
    task = CreateObject("roSGNode","ApiTask")
    task.operation = "provider-progress"
    task.origin = m.origin
    task.selectedId = m.playingItem.id
    task.token = m.token
    task.position = seconds
    task.duration = duration
    task.completed = completed
    ' Preserve the order of writes across episode changes, including a slow
    ' final request from the previous video. Keep only the newest queued point.
    if m.progressWrites = invalid then m.progressWrites = []
    count = m.progressWrites.Count()
    if count > 0 and m.progressWrites[count - 1].selectedId = task.selectedId then m.progressWrites.Pop()
    m.progressWrites.Push(task)
    sendProgress()
end sub

sub sendProgress()
    if m.progressTask <> invalid then return
    while m.progressWrites.Count() > 0
        task = m.progressWrites.Shift()
        if task.token = m.token
            m.progressTask = task
            task.ObserveField("result", "progressWritten")
            task.control = "RUN"
            return
        end if
    end while
    if m.refreshProgressHome = true
        m.refreshProgressHome = false
        if m.provider and m.showHome and not m.busy and not m.video.visible then loadPage()
    end if
end sub

sub progressWritten()
    if m.progressTask = invalid then return
    m.progressTask.UnobserveField("result")
    m.progressTask = invalid
    sendProgress()
end sub

function playbackContent(data as Object) as Object
    content = CreateObject("roSGNode", "ContentNode")
    content.url = m.origin + data.url
    content.streamFormat = data.type
    content.title = m.playingItem.title
    if GetInterface(data.title, "ifString") <> invalid and data.title <> "" then content.title = data.title
    content.HttpCertificatesFile = "common:/certs/ca-bundle.crt"
    ' The dedicated roHttpAgent owns the cookie jar. HttpCookies would replace it.
    if data.type = "mp4" and m.playingItem.kind <> "live"
        content.url = content.url + "?attempt=" + m.attempt
        if m.retryAt <> invalid
            content.PlayStart = m.retryAt
        else if not m.fromStart and data.resumeAt <> invalid and data.resumeAt >= 1
            content.PlayStart = Int(data.resumeAt)
        end if
    end if
    return content
end function
