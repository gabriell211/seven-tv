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
        showNextHint(true)
        m.started = true
        m.videoDeadline.control = "stop"
        if m.format = "mp4" then m.progressTimer.control = "start"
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
    detachVideo()
    releaseStream()
end sub

sub writeProgress()
    savePosition(false)
end sub

sub savePosition(completed as Boolean)
    if m.format <> "mp4" or not m.started or m.playingItem.kind = "live" then return
    seconds = m.video.position
    duration = m.video.duration
    if not canSavePosition(seconds, duration) then return
    if not completed and (seconds < 5 or seconds = m.previousPosition) then return
    m.previousPosition = seconds
    task = CreateObject("roSGNode","ApiTask")
    task.operation = "provider-progress"
    task.origin = m.origin
    task.selectedId = m.playingItem.id
    task.token = m.token
    task.position = seconds
    task.duration = duration
    task.completed = completed
    m.progressTask = task
    task.control = "RUN"
end sub

function playbackContent(data as Object) as Object
    content = CreateObject("roSGNode", "ContentNode")
    content.url = m.origin + data.url
    content.streamFormat = data.type
    content.title = m.playingItem.title
    content.HttpCertificatesFile = "common:/certs/ca-bundle.crt"
    content.HttpCookies = ["dom=" + Mid(m.origin, 9) + ";path=/;name=__Host-seven_tv_provider;val=" + m.token + ";"]
    if data.type = "mp4"
        content.url = content.url + "?attempt=" + m.attempt
        if m.retryAt <> invalid
            content.PlayStart = m.retryAt
        else if not m.fromStart and data.resumeAt <> invalid and data.resumeAt >= 5
            content.PlayStart = Int(data.resumeAt)
        end if
    end if
    return content
end function
