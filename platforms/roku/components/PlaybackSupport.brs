' One private agent per video. Never mix the metadata cookie and an explicit jar.
function playbackCookie(data as Dynamic) as String
    if m.playingItem = invalid or not validPlayback(data, m.playingItem.id, false) then return ""
    cookie = mediaCookie(m.origin, m.token)
    if cookie = invalid then return ""
    return "dom=" + cookie.domain + ";path=/;name=" + cookie.name + ";val=" + cookie.value + ";"
end function

sub startNativeVideo(content as Object, agent as Object)
    m.video.SetHttpAgent(agent)
    m.video.content = content
    m.video.visible = true
    if m.liveInline then renderLiveControls()
    if m.liveInline and (m.resumeLiveFullscreen or m.liveFullscreen)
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

function scheduleVideoRetry(failure as Object) as Boolean
    if m.started or m.triedVideoJar or m.busy or not m.video.visible then return false
    if failure.category <> "http" or failure.code >= 400 then return false
    if m.videoSource = invalid or m.pendingLink <> invalid then return false
    ' Keep the same authorized stream ID. Do not start a second HLS job.
    m.triedVideoJar = true
    m.retrySource = m.videoSource
    m.videoDeadline.control = "stop"
    hideNextHint()
    m.video.visible = false
    m.video.control = "stop"
    m.video.content = invalid
    m.video.SetHttpAgent(CreateObject("roHttpAgent"))
    m.top.SetFocus(true)
    showVideoLoader(true)
    m.retryVideoTimer.control = "start"
    return true
end function

sub cancelVideoRetry()
    m.retryVideoTimer.control = "stop"
    m.retrySource = invalid
    m.cancelPlay = true
    endPlayback(false)
end sub

sub retryVideoSource()
    source = m.retrySource
    if source = invalid then return
    m.retrySource = invalid
    if m.cancelPlay or m.pendingLink <> invalid or playbackCookie(source) = ""
        endPlayback(false)
        return
    end if
    session = mediaHttp()
    if not session.confirmed
        endPlayback(false)
        showPlaybackAlert("A TV não confirmou a sessão de vídeo. Entre na conta novamente.", false)
        return
    end if
    m.videoAuthReady = true
    startNativeVideo(playbackContent(source, false), session.agent)
end sub

' Read only an explicit HTTP status, never show or log the diagnostic URL or body.
function nativeHttpStatus(info as Dynamic) as Integer
    if type(info) <> "roAssociativeArray" then return 0
    for each key in ["httpStatusCode", "httpStatus", "statusCode"]
        status = safeErrorCode(info[key])
        if status >= 400 and status < 600 then return status
    end for
    if GetInterface(info.dbgmsg, "ifString") <> invalid
        pattern = CreateObject("roRegex", "(?:http(?:/[0-9.]+)?|status|response)(?:[ ]+status)?(?:[ ]+code)?[ :=]+([45][0-9][0-9])(?:[^0-9]|$)", "i")
        parts = pattern.Match(Left(info.dbgmsg, 512))
        if parts.Count() > 1 then return Int(Val(parts[1]))
    end if
    return 0
end function

sub dismissPlaybackAlert()
    hideErrorArt()
    m.playbackAlert.visible = false
    m.top.findNode("catalogStatus").visible = true
    m.retryTitle = invalid
    m.top.findNode("alertTitle").text = ""
    m.top.findNode("alertBody").text = ""
    m.top.findNode("alertHelp").text = ""
end sub

sub showPlaybackAlert(message as String, allowRetry = true as Boolean)
    setNotice(message)
    if m.pendingLink <> invalid or m.video.visible then return
    m.retryTitle = invalid
    if allowRetry then m.retryTitle = m.playingItem
    title = "Não foi possível reproduzir"
    if m.playingItem <> invalid then title = title + "  ·  " + m.playingItem.title
    help = "Voltar   Fechar"
    if m.retryTitle <> invalid then help = "OK   Tentar novamente          Voltar   Fechar"
    m.top.findNode("alertTitle").text = title
    m.top.findNode("alertBody").text = message
    m.top.findNode("alertHelp").text = help
    m.top.findNode("catalogStatus").visible = false
    m.playbackAlert.visible = true
    m.playbackAlert.SetFocus(true)
end sub

function playbackAlertKey(key as String) as Boolean
    again = LCase(key) = "ok" or key = "play"
    if not again and key <> "back" and key <> "left" then return true
    if again and m.busy then return true
    item = m.retryTitle
    dismissPlaybackAlert()
    setNotice("")
    focusCatalog()
    if again and item <> invalid then playItem(item, m.fromStart)
    return true
end function
