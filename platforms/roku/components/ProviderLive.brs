sub initLive()
    m.livePanel = m.top.findNode("livePanel")
    m.liveControls = m.top.findNode("liveControls")
    m.liveControls.ObserveField("itemSelected", "liveControlSelected")
    m.liveStatusTimer = m.top.findNode("liveStatusTimer")
    m.liveGuideTimer = m.top.findNode("liveGuideTimer")
    m.liveStatusTimer.ObserveField("fire", "requestLiveStatus")
    m.liveGuideTimer.ObserveField("fire", "requestLiveGuide")
    m.liveStatusTask = invalid
    m.liveGuideTask = invalid
    m.liveInline = false
    m.liveFullscreen = false
    m.liveMonitoring = false
    m.liveStreamId = ""
    m.pendingLive = invalid
    m.pendingNavigation = invalid
    m.pendingSearch = invalid
    m.localStopPending = false
    m.pendingLiveReconnect = false
    m.liveReconnects = 0
    m.liveExpired = false
    m.resumeLiveFullscreen = false
    m.sessionExpired = false
end sub

function liveMode() as Boolean
    return m.provider and m.kind = "live" and not m.liveGrid and m.collection = "" and m.query = "" and m.folderId = "" and not m.showHome and not m.settingsOpen
end function

sub showLiveSurface()
    active = liveMode()
    m.top.findNode("livePreview").visible = active
    m.livePanel.visible = active and not m.liveFullscreen
    m.channelList.translation = [458, 195]
    m.channelList.itemSize = [468, 42]
    m.channelList.numRows = 8
    m.top.findNode("catalogTitle").width = 470
    m.top.findNode("catalogStatus").width = 470
    for each id in ["detailArt", "detailTitle", "detailCategory", "detailSynopsis", "detailActions"]
        m.top.findNode(id).visible = not active
    end for
    if active
        m.channelList.itemSize = [275, 42]
        m.top.findNode("catalogTitle").width = 278
        m.top.findNode("catalogStatus").width = 278
        if m.playingItem <> invalid and m.video.visible and m.liveInline
            m.top.findNode("liveTitle").text = m.playingItem.title
        else
            m.top.findNode("liveTitle").text = "Ao vivo"
            m.top.findNode("liveState").text = "Escolha um canal na lista."
            m.top.findNode("liveNow").text = ""
            m.top.findNode("liveNext").text = ""
        end if
        renderLiveControls()
    end if
end sub

sub renderLiveControls()
    m.liveControls.visible = m.video.visible and m.liveInline
    m.top.findNode("liveHelp").visible = not m.liveControls.visible
    focused = m.liveControls.itemFocused
    keepFocus = m.liveControls.HasFocus()
    content = CreateObject("roSGNode", "ContentNode")
    toggle = "Pausar"
    if m.video.state = "paused" then toggle = "Reproduzir"
    content.CreateChild("ContentNode").title = toggle
    content.CreateChild("ContentNode").title = "Tela cheia"
    content.CreateChild("ContentNode").title = "Ir ao vivo"
    favorite = "Favoritar canal"
    listed = "Minha lista"
    if m.playingItem <> invalid and m.video.visible
        if m.playingItem.favorite = true then favorite = "Remover favorito"
        if m.playingItem.listed = true then listed = "Remover da lista"
    end if
    content.CreateChild("ContentNode").title = favorite
    content.CreateChild("ContentNode").title = listed
    content.CreateChild("ContentNode").title = "Parar transmissão"
    m.liveControls.content = content
    if keepFocus and focused >= 0 and focused < content.GetChildCount() then m.liveControls.jumpToItem = focused
end sub

sub layoutLiveVideo(embedded as Boolean)
    m.video.enableUI = not embedded
    m.video.translation = [0, 0]
    m.video.width = 1280
    m.video.height = 720
    if embedded
        m.video.translation = [750, 195]
        m.video.width = 475
        m.video.height = 267
    end if
end sub

sub enterLiveFullscreen()
    if not m.video.visible or not m.liveInline then return
    m.liveFullscreen = true
    m.livePanel.visible = false
    layoutLiveVideo(false)
    if m.videoLoader.visible then showVideoLoader(true)
    m.video.SetFocus(true)
end sub

sub leaveLiveFullscreen()
    if not m.liveFullscreen then return
    m.liveFullscreen = false
    layoutLiveVideo(true)
    if m.videoLoader.visible then showVideoLoader(true)
    m.livePanel.visible = liveMode()
    m.channelList.SetFocus(true)
end sub

sub liveControlSelected()
    if m.busy or not liveMode() then return
    index = m.liveControls.itemSelected
    if index = 0
        if not m.video.visible then return
        toggleLivePlayback()
    else if index = 1
        enterLiveFullscreen()
    else if index = 2
        if m.video.visible then reconnectLive(true)
    else if index = 3 or index = 4
        if m.playingItem = invalid or not m.video.visible then return
        m.selected = m.playingItem
        m.selectedId = m.playingItem.id
        m.saveCollection = "favorites"
        m.saveEnabled = m.playingItem.favorite <> true
        if index = 4
            m.saveCollection = "watchlist"
            m.saveEnabled = m.playingItem.listed <> true
        end if
        startRequest("provider-save")
    else if index = 5
        if m.video.visible then endPlayback(false)
        m.channelList.SetFocus(true)
    end if
end sub

sub toggleLivePlayback()
    if not m.video.visible or not m.liveInline then return
    if m.liveExpired
        reconnectLive(true)
    else if m.video.state = "paused"
        m.video.control = "resume"
    else
        m.video.control = "pause"
    end if
    renderLiveControls()
end sub

sub expireLiveSession()
    stopLiveMonitoring()
    m.videoDeadline.control = "stop"
    m.progressTimer.control = "stop"
    hideNextHint()
    clearLiveTransitions()
    m.video.visible = false
    m.video.control = "stop"
    showVideoLoader(false)
    if m.busy
        m.sessionExpired = true
        setNotice("Sessão expirada. Entrando novamente...")
        return
    end if
    forgetProviderSession()
    providerInit()
end sub

sub reconnectLive(manual = false as Boolean, failure = "" as String)
    if not m.liveInline or not m.video.visible or m.playingItem = invalid then return
    if manual and m.busy then return
    if manual then m.liveReconnects = 0
    if m.liveReconnects >= 1
        endPlayback(false)
        message = "A transmissão foi interrompida. Escolha o canal para tentar novamente."
        if failure <> "" then message = failure
        setNotice(message)
        m.top.findNode("liveState").text = message
        return
    end if
    if not manual then m.liveReconnects = m.liveReconnects + 1
    m.pendingLive = m.playingItem
    m.pendingLiveReconnect = true
    m.resumeLiveFullscreen = m.liveFullscreen
    finishLiveTransition()
    if m.pendingLive <> invalid then m.top.findNode("liveState").text = "Reconectando..."
end sub

sub requestLiveGuide()
    if not m.liveInline or not m.video.visible or m.playingItem = invalid or m.liveGuideTask <> invalid then return
    task = CreateObject("roSGNode", "ApiTask")
    task.operation = "provider-guide"
    task.origin = m.origin
    task.token = m.token
    task.selectedId = m.playingItem.id
    m.liveGuideTask = task
    task.ObserveField("result", "liveGuideReady")
    task.control = "RUN"
end sub

sub liveGuideReady()
    task = m.liveGuideTask
    if task = invalid then return
    task.UnobserveField("result")
    m.liveGuideTask = invalid
    if not m.liveInline or not m.video.visible or m.playingItem = invalid then return
    if task.selectedId <> m.playingItem.id then return
    result = task.result
    if result <> invalid and result.status = 401
        expireLiveSession()
        return
    end if
    if result = invalid or result.status <> 200 or type(result.data) <> "roAssociativeArray"
        m.top.findNode("liveNow").text = "Programação indisponível"
        m.top.findNode("liveNext").text = ""
        return
    end if
    now = "Programação indisponível"
    nextTitle = ""
    if type(result.data.current) = "roAssociativeArray"
        if GetInterface(result.data.current.title, "ifString") <> invalid then now = "Agora  ·  " + Left(result.data.current.title, 60)
    end if
    if type(result.data.next) = "roAssociativeArray"
        if GetInterface(result.data.next.title, "ifString") <> invalid then nextTitle = "A seguir  ·  " + Left(result.data.next.title, 60)
    end if
    m.top.findNode("liveNow").text = now
    m.top.findNode("liveNext").text = nextTitle
end sub

sub requestLiveStatus()
    if not m.liveInline or not m.video.visible or m.liveStreamId = "" or m.liveStatusTask <> invalid then return
    task = CreateObject("roSGNode", "ApiTask")
    task.operation = "provider-stream-status"
    task.origin = m.origin
    task.token = m.token
    task.selectedId = m.liveStreamId
    m.liveStatusTask = task
    task.ObserveField("result", "liveStatusReady")
    task.control = "RUN"
end sub

sub liveStatusReady()
    task = m.liveStatusTask
    if task = invalid then return
    task.UnobserveField("result")
    m.liveStatusTask = invalid
    if not m.liveInline or not m.video.visible or task.selectedId <> m.liveStreamId then return
    result = task.result
    if result <> invalid and result.status = 401
        expireLiveSession()
        return
    end if
    if result <> invalid and result.status = 404
        liveStreamStopped()
        return
    end if
    if result = invalid or result.status <> 200 or type(result.data) <> "roAssociativeArray"
        m.top.findNode("liveState").text = "Verificando transmissão..."
        return
    end if
    state = result.data.state
    label = "Verificando transmissão..."
    if state = "live"
        label = "● AO VIVO"
        if m.video.state = "paused" then label = "Pausado · transmissão ativa"
        if m.video.state = "buffering" then label = "Carregando transmissão..."
    end if
    if state = "interrupted" or state = "ended"
        liveStreamStopped()
        return
    end if
    m.top.findNode("liveState").text = label
end sub

sub liveStreamStopped()
    if m.video.state = "paused"
        m.liveExpired = true
        m.top.findNode("liveState").text = "Transmissão encerrada. Reproduza para atualizar."
        return
    end if
    reconnectLive()
end sub

sub startLiveMonitoring()
    if not m.liveInline or m.liveMonitoring then return
    m.liveMonitoring = true
    m.top.findNode("liveState").text = "Verificando transmissão..."
    requestLiveGuide()
    if m.liveStreamId <> ""
        requestLiveStatus()
        m.liveStatusTimer.control = "start"
    else
        ' Direct MP4 has no HLS job/status ID. Only report local playback, not verified live.
        m.top.findNode("liveState").text = "Em reprodução"
    end if
    m.liveGuideTimer.control = "start"
end sub

sub stopLiveMonitoring()
    m.liveStatusTimer.control = "stop"
    m.liveGuideTimer.control = "stop"
    m.liveMonitoring = false
    m.liveStreamId = ""
    m.liveExpired = false
    if m.liveGuideTask <> invalid
        m.liveGuideTask.UnobserveField("result")
        m.liveGuideTask = invalid
    end if
    if m.liveStatusTask <> invalid
        m.liveStatusTask.UnobserveField("result")
        m.liveStatusTask = invalid
    end if
end sub

sub queueLiveChannel(item as Object)
    if not validItemId(item.id) or m.busy then return
    if m.playingItem <> invalid and m.video.visible
        if m.playingItem.id = item.id
            enterLiveFullscreen()
            return
        end if
        m.pendingLive = item
        m.pendingLiveReconnect = false
        m.resumeLiveFullscreen = false
        finishLiveTransition()
    else
        playItem(item)
    end if
end sub

sub finishLiveTransition()
    needsRelease = m.stopPath <> "" or m.queuedStopPath <> ""
    endPlayback(false)
    if not needsRelease
        if m.busy
            m.localStopPending = true
        else
            completeLiveStop({status: 200})
        end if
    end if
end sub

sub clearLiveTransitions()
    m.pendingNavigation = invalid
    m.pendingSearch = invalid
    m.pendingLive = invalid
    m.pendingLiveReconnect = false
    m.localStopPending = false
    m.resumeLiveFullscreen = false
end sub

sub completeLiveStop(result as Object)
    m.localStopPending = false
    if result.status <> 200
        clearLiveTransitions()
        m.pendingLink = invalid
        m.nextEpisode = invalid
        showVideoLoader(false)
        setNotice("Não foi possível encerrar a transmissão. Tente novamente.")
        if liveMode() then m.top.findNode("liveState").text = "Não foi possível encerrar a transmissão."
        return
    end if
    ' An external launch supersedes navigation/reconnect; dispatch only after stop completes.
    if m.pendingLink <> invalid
        clearLiveTransitions()
        return
    end if
    if m.pendingSearch <> invalid
        query = m.pendingSearch
        clearLiveTransitions()
        browseSearch(query)
        return
    end if
    if m.pendingNavigation <> invalid
        index = m.pendingNavigation
        clearLiveTransitions()
        chooseNavigation(index)
        return
    end if
    if m.pendingLive <> invalid
        item = m.pendingLive
        reconnecting = m.pendingLiveReconnect
        m.pendingLive = invalid
        m.pendingLiveReconnect = false
        if m.token <> "" and liveMode()
            playItem(item, false, reconnecting)
        else
            m.resumeLiveFullscreen = false
            setNotice("Não foi possível abrir o canal. Tente novamente.")
        end if
        return
    end if
    playSuccessor()
end sub
