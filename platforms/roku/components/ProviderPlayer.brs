sub playItem(item as Object, fromStart = false as Boolean, reconnect = false as Boolean)
    if item = invalid or m.busy then return
    if not validItemId(item.id) then return
    if m.video.visible and m.liveInline and item.kind = "live"
        queueLiveChannel(item)
        return
    end if
    dismissPlaybackAlert()
    hideErrorArt()
    m.videoSource = invalid
    m.triedVideoJar = reconnect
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
    m.knownDuration = 0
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
        message = playbackRequestNotice(result)
        canRetry = result.status <> 403 and result.status <> 404 and result.status <> 410 and result.status <> 429
        if type(data) = "roAssociativeArray" and data.code = "provider_denied" then canRetry = false
        print "Seven TV: início de reprodução recusado, HTTP "; safeErrorCode(result.status)
        m.resumeLiveFullscreen = false
        if m.liveInline then m.top.findNode("liveState").text = message
        focusCatalog()
        showPlaybackAlert(message, canRetry)
        restricted = result.status = 401 or result.status = 403 or result.status = 404 or result.status = 410 or result.status = 429
        if type(data) = "roAssociativeArray"
            if data.code = "provider_denied" or data.code = "play_busy" then restricted = true
        end if
        if not restricted
            if result.status <= 0 then showErrorArt("network") else showErrorArt(m.playingItem.kind)
        end if
        return
    end if
    m.videoSource = data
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
    if data.favorite <> invalid then m.playingItem.favorite = data.favorite = true
    if data.listed <> invalid then m.playingItem.listed = data.listed = true
    m.nextEpisode = episodeAfter(m.playingItem, data.nextEpisode)
    content = playbackContent(data)
    if m.format = "mp4" and content.PlayStart <> invalid then m.previousPosition = content.PlayStart
    agent = CreateObject("roHttpAgent")
    agent.SetCertificatesFile("common:/certs/ca-bundle.crt")
    agent.EnableCookies()
    m.videoAuthReady = content.HttpCookies <> invalid and content.HttpCookies.Count() = 1
    startNativeVideo(content, agent)
end sub

sub hideNextHint()
    m.nextHintTimer.control = "stop"
    m.nextHint.visible = false
    m.countingNext = false
end sub

sub showNextHint(temporary as Boolean)
    hideNextHint()
    if not m.video.visible or m.nextEpisode = invalid then return
    label = episodeLabel(m.nextEpisode)
    if label <> "" then label = label + "   ·   "
    m.top.findNode("nextEpisodeName").text = label + m.nextEpisode.title
    m.top.findNode("nextLabelTime").text = "↓  Próximo episódio"
    m.top.findNode("nextBar").width = 0
    m.nextHint.visible = true
    if temporary then m.nextHintTimer.control = "start"
end sub

sub updateUpNext()
    if not m.video.visible or m.video.state <> "playing" or m.nextEpisode = invalid then return
    position = m.video.position
    duration = m.video.duration
    nearEnd = false
    if validPlaybackTime(position) and validPlaybackTime(duration) and duration >= 45
        leftSeconds = duration - position
        nearEnd = leftSeconds > 0 and leftSeconds <= 15
    end if
    if not nearEnd
        if m.countingNext then hideNextHint()
        return
    end if
    if not m.countingNext
        showNextHint(false)
        m.countingNext = true
    end if
    if m.autoNext
        seconds = Int(leftSeconds)
        if seconds < leftSeconds then seconds = seconds + 1
        m.top.findNode("nextLabelTime").text = "↓  Próximo episódio em " + seconds.ToStr() + " s"
        m.top.findNode("nextBar").width = Int(441 * (15 - leftSeconds) / 15)
    end if
end sub

sub providerVideoState()
    state = m.video.state
    if state <> "playing" then m.upNextClock.control = "stop"
    if state = "playing"
        hideErrorArt()
        m.videoAuthReady = true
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
        if m.nextEpisode <> invalid then m.upNextClock.control = "start"
        m.started = true
        m.videoDeadline.control = "stop"
        if m.format = "mp4"
            if m.playingItem.kind = "live" then return
            if validPlaybackTime(m.video.duration) and m.video.duration > 0 then m.knownDuration = m.video.duration
            m.progressTimer.duration = 10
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
        if not m.started
            playbackFailure("ended")
        else if m.liveInline
            reconnectLive()
        else
            finishEpisode()
        end if
    else if state = "stopped" and m.started and m.video.visible
        playbackFailure("ended")
    end if
end sub

sub finishEpisode()
    if not m.started or not m.autoNext then m.nextEpisode = invalid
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
        point = invalid
        if m.video.content <> invalid then point = m.video.content.PlayStart
        if m.started and validPlaybackTime(m.video.position) and m.video.position >= 5 then point = m.video.position
        if validPlaybackTime(point) and point >= 5
            m.retryAt = Int(point)
            if m.started then savePosition(false)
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
    ' Reopening the same forbidden media or starting a conversion cannot restore access.
    blocked = failure.category = "drm" or (failure.category = "http" and (failure.code = 401 or failure.code = 403 or failure.code = 429))
    if not blocked and scheduleVideoRetry(failure) then return
    if m.liveInline and not blocked
        reconnectLive(false, failure.message)
        return
    end if
    if not blocked and shouldConvert(m.format, m.started, m.converted, m.playingItem.kind = "live")
        ' The same attempt lets the server block a conversion after a provider denial.
        m.converted = true
        detachVideo()
        showVideoLoader(true)
        startRequest("provider-compat")
        return
    end if
    endPlayback(false)
    showPlaybackAlert(failure.message, not blocked)
    if not blocked then showErrorArt(m.playingItem.kind)
    if liveMode() then m.top.findNode("liveState").text = failure.message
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
    if result.status = 404 or result.status = 410 then return "Este título saiu do catálogo. Escolha outro."
    if code = "play_stream" then return "A fonte não enviou vídeo a tempo. Escolha outro título ou tente novamente."
    if code = "play_unavailable" then return "A fonte de vídeo está indisponível."
    if code = "play_range" then return "A fonte não aceitou esta posição do vídeo. Tente do início."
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
    else if reason = "ended"
        category = "ended"
    else if type(info) = "roAssociativeArray"
        kind = info.category
        if kind = invalid then kind = info.category_name
        if kind = "http" or kind = "drm" or kind = "mediaerror" or kind = "mediaplayer"
            category = kind
            detail = safeErrorCode(info.errcode)
            http = nativeHttpStatus(info)
            if category = "http" and http > 0
                code = http
            else if category = "http" and (detail = 401 or detail = 403 or detail = 429 or detail = 503)
                code = detail
            else if code = 0 or code = -1
                code = detail
            end if
        end if
    end if
    message = "Reprodução interrompida."
    if category = "timeout" then message = "Tempo limite de reprodução."
    if category = "ended" then message = "A transmissão terminou antes do esperado."
    if category = "http"
        message = "O player não conseguiu abrir o vídeo."
        if code <> 0 then message = message + " Roku " + code.ToStr() + "."
        if nativeHttpStatus(info) > 0 then message = "O servidor recusou a solicitação de vídeo (HTTP " + code.ToStr() + ")."
    end if
    if category = "http" and code = 401 then message = "Sessão de reprodução recusada (401)."
    if category = "http" and code = 403 then message = "Acesso à reprodução recusado (403)."
    if category = "http" and code = 429 then message = "Limite de reproduções atingido (429)."
    if category = "http" and code = 503 then message = "Servidor indisponível (503)."
    if not authReady and category = "player" then message = "Sessão de mídia não confirmada."
    if category = "player" or category = "mediaerror" or category = "mediaplayer" or category = "drm"
        if authReady and code <> 0 then message = message + " Código " + code.ToStr() + "."
    end if
    if category = "http" and code = 401
        message = message + " Entre na conta novamente."
    else if category <> "drm" and not (category = "http" and (code = 403 or code = 429))
        message = message + " Tente de novo."
    end if
    return {message: message, category: category, code: code}
end function

sub detachVideo()
    m.retryVideoTimer.control = "stop"
    m.retrySource = invalid
    m.videoSource = invalid
    m.upNextClock.control = "stop"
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
    refreshHome = homeMode() and m.nextEpisode = invalid and m.pendingLink = invalid and m.format = "mp4" and m.started and not m.firstPosition
    detachVideo()
    releaseStream()
    if refreshHome and not m.busy then loadPage()
    if m.activeLink <> invalid
        m.activeLink = invalid
        if m.pendingLink = invalid then launchComplete()
    end if
end sub

sub writeProgress()
    savePosition(false)
end sub

function validPlaybackTime(value as Dynamic) as Boolean
    if value = invalid then return false
    number = GetInterface(value, "ifInt") <> invalid or GetInterface(value, "ifFloat") <> invalid or GetInterface(value, "ifDouble") <> invalid or GetInterface(value, "ifLongInt") <> invalid
    return number and value >= 0 and value <= 172801
end function

sub savePosition(completed as Boolean)
    if m.format <> "mp4" or not m.started or m.playingItem = invalid or m.playingItem.kind = "live" then return
    seconds = m.video.position
    duration = m.video.duration
    if validPlaybackTime(duration) and duration > 0 then m.knownDuration = duration
    if completed
        ' Some devices clear position as soon as the Video state becomes finished.
        duration = m.knownDuration
        seconds = duration
    end if
    if not validPlaybackTime(seconds) or not validPlaybackTime(duration) then return
    if not canSavePosition(seconds, duration) then return
    if not completed
        if seconds <= 0 or seconds = m.previousPosition then return
        if m.playingItem.kind <> "series" and seconds < 5 then return
        if m.firstPosition and seconds < m.previousPosition then return
    end if
    if m.firstPosition and m.video.state = "playing" and not completed
        m.progressTimer.control = "stop"
        m.progressTimer.duration = 10
        m.progressTimer.control = "start"
    end if
    m.firstPosition = false
    m.previousPosition = seconds
    ' Preserve the order of writes across episode changes, including a slow
    ' final request from the previous video. Keep only the newest queued point.
    point = {selectedId:m.playingItem.id, item:m.playingItem, token:m.token, attempt:m.attempt, position:seconds, duration:duration, completed:completed, retried:false}
    if m.progressWrites = invalid then m.progressWrites = []
    count = m.progressWrites.Count()
    if count > 0 and m.progressWrites[count - 1].selectedId = point.selectedId then m.progressWrites.Pop()
    m.progressWrites.Push(point)
    sendProgress()
end sub

sub sendProgress()
    if m.progressTask <> invalid then return
    while m.progressWrites.Count() > 0
        point = m.progressWrites.Shift()
        if point.token = m.token and m.token <> ""
            task = CreateObject("roSGNode","ApiTask")
            task.operation = "provider-progress"
            task.origin = m.origin
            task.selectedId = point.selectedId
            task.token = point.token
            task.position = point.position
            task.duration = point.duration
            task.completed = point.completed
            m.progressPoint = point
            m.progressTask = task
            task.ObserveField("result", "progressWritten")
            task.control = "RUN"
            return
        end if
    end while
    if m.refreshProgressHome = true
        m.refreshProgressHome = false
        if m.provider and homeMode() and not m.busy and not m.video.visible
            if m.expanded or m.top.dialog <> invalid
                retryLater("provider-home")
            else
                loadPage()
            end if
        end if
    end if
end sub

sub rememberProgress(point as Object)
    if type(m.home) <> "roAssociativeArray" or type(m.home.continueWatching) <> "roArray" then return
    ' Match the server's latest episode per series and completion threshold.
    recent = []
    item = point.item
    if not point.completed and point.position < point.duration - 1
        updated = {}
        updated.Append(item)
        updated.resumeAt = point.position
        updated.duration = point.duration
        recent.Push(updated)
    end if
    for each entry in m.home.continueWatching
        if type(entry) = "roAssociativeArray"
            sameSeries = item.kind = "series" and item.seriesTitle <> invalid and item.seriesTitle <> "" and entry.kind = "series" and item.seriesTitle = entry.seriesTitle
            if entry.id <> point.selectedId and not sameSeries then recent.Push(entry)
        end if
        if recent.Count() >= 12 then exit for
    end for
    m.home.continueWatching = recent
end sub

sub progressWritten()
    if m.progressTask = invalid then return
    result = m.progressTask.result
    point = m.progressPoint
    m.progressTask.UnobserveField("result")
    m.progressTask = invalid
    m.progressPoint = invalid
    if point <> invalid and point.token = m.token
        status = 0
        if result <> invalid and result.status <> invalid then status = result.status
        if status = 401
            m.progressWrites = []
            m.refreshProgressHome = false
            expireLiveSession()
            return
        else if status = 200
            rememberProgress(point)
        else
            newer = m.progressWrites.Count() > 0 and m.progressWrites[0].selectedId = point.selectedId
            if not newer and not point.retried and (status <= 0 or status = 408 or status >= 500)
                point.retried = true
                m.progressWrites.Unshift(point)
            else if not newer and point.attempt = m.attempt
                m.previousPosition = -1
                setNotice("Não foi possível salvar o progresso.")
            end if
        end if
    end if
    sendProgress()
end sub

function playbackContent(data as Object, useMetadata = true as Boolean) as Object
    content = CreateObject("roSGNode", "ContentNode")
    content.url = m.origin + data.url
    content.streamFormat = data.type
    content.title = m.playingItem.title
    if GetInterface(data.title, "ifString") <> invalid and data.title <> "" then content.title = data.title
    content.HttpCertificatesFile = "common:/certs/ca-bundle.crt"
    content.live = m.playingItem.kind = "live"
    if useMetadata
        cookie = playbackCookie(data)
        if cookie <> "" then content.HttpCookies = [cookie]
    end if
    if data.type = "mp4" and m.playingItem.kind <> "live"
        content.url = content.url + "?attempt=" + m.attempt
        if m.retryAt <> invalid
            content.PlayStart = m.retryAt
        else if not m.fromStart and validPlaybackTime(data.resumeAt) and data.resumeAt >= 1 and data.resumeAt < 172800
            content.PlayStart = Int(data.resumeAt)
        end if
    end if
    return content
end function
