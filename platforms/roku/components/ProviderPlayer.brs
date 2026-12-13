sub playItem(item as Object, fromStart = false as Boolean)
    if not validItemId(item.id) then return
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
    setNotice("")
    showVideoLoader(true)
    startRequest("provider-play")
end sub

sub playbackResult(result as Object, compatibility as Boolean)
    data = result.data
    if result.status <> 200 or not validPlayback(data, m.playingItem.id, compatibility)
        showVideoLoader(false)
        if m.cancelPlay then return
        if result.status = 404 or result.status = 410
            loadPage()
            return
        end if
        message = "Não foi possível iniciar este título."
        if result.status = 429 then message = "Aguarde antes de tentar novamente."
        if data <> invalid and data.code = "provider_denied" then message = "A fonte recusou este título."
        if data <> invalid and data.code = "play_busy" then message = "Outra reprodução está em uso."
        setNotice(message)
        return
    end if
    m.format = data.type
    if data.type = "hls" then m.stopPath = data.stop
    if m.cancelPlay
        showVideoLoader(false)
        releaseStream()
        return
    end if
    m.nextEpisode = episodeAfter(m.playingItem, data.nextEpisode)
    content = playbackContent(data)
    if m.format = "mp4" and content.PlayStart <> invalid then m.previousPosition = content.PlayStart
    m.video.SetHttpAgent(mediaHttp())
    m.video.content = content
    m.video.visible = true
    showNextHint(false)
    m.video.SetFocus(true)
    m.videoDeadline.control = "start"
    m.video.control = "play"
    setNotice("")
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
        showNextHint(false)
        if m.started then m.videoDeadline.control = "start"
    else if state = "paused"
        showNextHint(false)
        m.videoDeadline.control = "stop"
        m.progressTimer.control = "stop"
        writeProgress()
    else if state = "error"
        playbackFailure()
    else if state = "finished"
        finishEpisode()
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
    playbackFailure()
end sub

sub playbackFailure()
    if shouldConvert(m.format, m.started, m.converted, m.playingItem.kind = "live")
        ' The same attempt lets the server block a conversion after a provider denial.
        m.converted = true
        detachVideo()
        showVideoLoader(true)
        startRequest("provider-compat")
        return
    end if
    endPlayback(false)
    setNotice("Reprodução interrompida. Pressione OK para tentar de novo.")
end sub

sub detachVideo()
    hideNextHint()
    m.videoDeadline.control = "stop"
    m.progressTimer.control = "stop"
    m.video.visible = false
    m.video.control = "stop"
    m.video.content = invalid
    focusCatalog()
end sub

sub releaseStream()
    if m.stopPath = "" then return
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
    content.HttpCookies = ["dom=" + Mid(m.origin, 9) + ";path=/;name=__Host-seven_tv_provider;val=" + m.token + ";"]
    if data.type = "mp4"
        content.url = content.url + "?attempt=" + m.attempt
        if m.retryAt <> invalid
            content.PlayStart = m.retryAt
        else if not m.fromStart and data.resumeAt <> invalid and data.resumeAt >= 1
            content.PlayStart = Int(data.resumeAt)
        end if
    end if
    return content
end function
