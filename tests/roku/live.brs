' Orchestration test: a fake Video and synchronous API response delivery keep
' network and decoder behavior out of this test. The normal scene test binds
' ContentNode on the real Video node separately.
function stepTest(phase as Integer) as Boolean
    if m.busy or not m.homeReady then return false
    m.testLive = true
    m.video.UnobserveField("state")
    m.video = {visible:false,state:"stopped",control:"stop",position:0,duration:0,errorCode:0,errorInfo:invalid,content:invalid,setHttpAgent:fakeVideoAgent,setFocus:fakeVideoFocus}
    cached = m.home
    if not testCatalogRecovery(cached) then return false
    channels = [{id:"52345678-1234-1234-1234-123456789012",kind:"live",title:"Canal HLS"},{id:"62345678-1234-1234-1234-123456789012",kind:"live",title:"Canal MP4"}]
    catalog = {status:200,data:{items:channels,state:"ready",total:2,groups:[]}}
    stream = "/api/provider/streams/72345678-1234-1234-1234-123456789012"
    hls = {status:200,data:{type:"hls",url:stream+"/index.m3u8",stop:stream+"/stop",favorite:true,listed:true}}
    mp4 = {status:200,data:{type:"mp4",url:"/api/provider/items/"+channels[1].id+"/media"}}
    stopped = {status:200,data:{ok:true}}
    chooseNavigation(1)
    finishLiveTestRequest(catalog)
    if not liveMode() or m.catalogItems.Count() <> 2 then return false
    if not testRetryCancellation(channels[0], hls, stopped) then return false
    queueLiveChannel(channels[0])
    finishLiveTestRequest(hls)
    if not m.video.visible or not m.liveInline or m.format <> "hls" or m.stopPath <> stream+"/stop" then return false
    if m.playingItem.favorite <> true or m.playingItem.listed <> true then return false

    ' Selecting the playing channel again expands it without opening another stream.
    showVideoLoader(true)
    queueLiveChannel(channels[0])
    if m.busy or not m.liveFullscreen or m.video.width <> 1280 or m.loaderShade.width <> 1280 then return false
    if not onKeyEvent("back", true) then return false
    if m.liveFullscreen or m.video.width <> 475 or m.loaderShade.width <> 475 or not m.channelList.HasFocus() then return false
    showVideoLoader(false)

    ' Deliver synthetic EPG and HLS status through the real handlers.
    m.liveGuideTask = {selectedId:m.playingItem.id,result:{status:200,data:{current:{title:"Atual"},next:{title:"Próximo"}}},unobserveField:fakeUnobserve}
    liveGuideReady()
    m.liveStatusTask = {selectedId:m.liveStreamId,result:{status:200,data:{state:"live"}},unobserveField:fakeUnobserve}
    liveStatusReady()
    if m.top.findNode("liveNow").text <> "Agora  ·  Atual" or m.top.findNode("liveNext").text <> "A seguir  ·  Próximo" then return false
    if m.top.findNode("liveState").text <> "● AO VIVO" then return false

    ' A new channel cannot open before release of the previous HLS.
    queueLiveChannel(channels[1])
    if m.operation <> "provider-stop" or m.pendingLive = invalid or m.video.visible or m.task.stopPath <> stream+"/stop" then return false
    if not libraryKey("back") or m.pendingLive <> invalid then return false
    finishLiveTestRequest(stopped)
    if m.busy or m.video.visible then return false
    queueLiveChannel(channels[0])
    finishLiveTestRequest(hls)
    queueLiveChannel(channels[1])
    finishLiveTestRequest(stopped)
    if m.operation <> "provider-play" or m.playingItem.id <> channels[1].id then return false
    finishLiveTestRequest(mp4)
    if not m.video.visible or m.format <> "mp4" or m.stopPath <> "" or m.liveStreamId <> "" then return false

    ' Direct MP4 has no HLS status route; timeout reconnects once and error ends it.
    m.liveGuideTask = {unobserveField:fakeUnobserve}
    startLiveMonitoring()
    if m.top.findNode("liveState").text <> "Em reprodução" or m.liveStatusTask <> invalid then return false
    reconnectLive(true)
    if m.liveReconnects <> 0 or m.operation <> "provider-play" then return false
    finishLiveTestRequest(mp4)
    onVideoDeadline()
    if m.liveReconnects <> 1 or m.operation <> "provider-play" then return false
    finishLiveTestRequest(mp4)
    playbackFailure("player")
    if m.video.visible or m.pendingLive <> invalid or m.liveReconnects <> 1 or m.busy then return false
    if not m.playbackAlert.visible or not onKeyEvent("back", true) then return false
    if m.playbackAlert.visible or not m.channelList.HasFocus() then return false

    ' Search accepts the text only after the HLS stop completes.
    queueLiveChannel(channels[0])
    finishLiveTestRequest(hls)
    browseSearch("filme")
    if m.operation <> "provider-stop" or m.pendingSearch <> "filme" or m.video.visible then return false
    finishLiveTestRequest(stopped)
    if m.operation <> "provider-catalog" or m.query <> "filme" then return false
    finishLiveTestRequest({status:200,data:{items:[],state:"ready",total:0,groups:[]}})
    if m.video.visible or m.liveInline or m.stopPath <> "" or m.pendingSearch <> invalid then return false

    ' Back from the navigation sidebar goes Home, releasing the current channel.
    chooseNavigation(1)
    finishLiveTestRequest(catalog)
    queueLiveChannel(channels[0])
    finishLiveTestRequest(hls)
    m.nav.SetFocus(true)
    if not libraryKey("back") then return false
    if m.operation <> "provider-stop" or m.pendingNavigation <> 0 or m.video.visible then return false
    finishLiveTestRequest(stopped)
    finishLiveTestRequest({status:200,data:cached})
    if not homeMode() or m.liveInline or m.video.visible then return false

    ' A native error reconnects HLS only after release, then does not loop.
    chooseNavigation(1)
    finishLiveTestRequest(catalog)
    queueLiveChannel(channels[0])
    finishLiveTestRequest(hls)
    playbackFailure()
    if m.operation <> "provider-stop" or m.liveReconnects <> 1 or m.pendingLive = invalid then return false
    finishLiveTestRequest(stopped)
    finishLiveTestRequest(hls)
    if m.liveReconnects <> 1 or not m.video.visible then return false
    if m.storeBuild
        ' Deep links take priority over a pending reconnect during another API request.
        startRequest("provider-save")
        m.selected = channels[0]
        m.saveCollection = "favorites"
        m.saveEnabled = true
        m.pendingLink = parseLaunch({mediaType:"movie",contentId:"82345678-1234-1234-1234-123456789012"})
        dispatchLaunch()
        ' Reset retry budget to exercise a deferred stop after a native error.
        m.liveReconnects = 0
        playbackFailure()
        if m.queuedStopPath = "" or m.video.visible then return false
        finishLiveTestRequest(stopped)
        if m.operation <> "provider-stop" or m.pendingLink = invalid then return false
        finishLiveTestRequest(stopped)
        if m.operation <> "provider-home" then return false
        finishLiveTestRequest({status:200,data:cached})
        if m.operation <> "provider-play" or m.playingItem.id <> "82345678-1234-1234-1234-123456789012" then return false
        finishLiveTestRequest({status:502,data:{code:"provider_denied"}})
    else
        playbackFailure("timeout")
        if m.operation <> "provider-stop" or m.video.visible or m.pendingLive <> invalid then return false
        finishLiveTestRequest(stopped)
    end if
    if m.video.visible or m.stopPath <> "" or m.pendingLive <> invalid or m.pendingLink <> invalid then return false
    if not m.playbackAlert.visible or not onKeyEvent("back", true) then return false
    if m.playbackAlert.visible or m.busy then return false
    m.pendingLive = channels[0]
    m.pendingLink = {home:true}
    completeLiveStop({status:503})
    if m.pendingLive <> invalid or m.pendingLink <> invalid or m.busy then return false
    if not testEarlyFinish(cached, hls, stopped) then return false
    if not testVodBookmarks(cached) then return false
    print "ROKU_LIVE_FLOW_OK"
    return true
end function

function testCatalogRecovery(cached as Object) as Boolean
    chooseNavigation(2)
    finishLiveTestRequest({status:503})
    if not homeMode() or m.currentNav <> 0 or not m.top.findNode("homePanel").visible then return false
    chooseNavigation(2)
    finishLiveTestRequest({status:200,data:{items:cached.movies,state:"ready",total:1,groups:["Aventura"]}})
    if not m.grid.visible or not m.catalogFilter.visible or not m.grid.HasFocus() then return false
    showCatalogFilter()
    if m.grid.visible or not m.filterOpen or not m.categories.HasFocus() then return false
    if not libraryKey("back") or m.filterOpen or not m.grid.visible then return false
    chooseNavigation(1)
    finishLiveTestRequest({status:503})
    if m.currentNav <> 2 or m.kind <> "movies" or liveMode() then return false
    if not m.grid.visible or not m.grid.HasFocus() or m.selected.id <> cached.movies[0].id then return false
    return not m.busy
end function

function testRetryCancellation(channel as Object, hls as Object, stopped as Object) as Boolean
    queueLiveChannel(channel)
    finishLiveTestRequest(hls)
    m.video.state = "error"
    m.video.errorInfo = {category:"http",errcode:2}
    m.video.errorCode = 2
    videoState()
    if m.busy or m.video.visible or not m.videoLoader.visible or not m.triedVideoJar then return false
    if m.retrySource = invalid or m.retrySource.url <> hls.data.url or m.stopPath <> hls.data.stop then return false
    if scheduleVideoRetry({category:"http",code:2}) then return false
    if not onKeyEvent("back", true) or m.retrySource <> invalid or m.videoLoader.visible then return false
    if not m.busy or m.operation <> "provider-stop" or m.task.stopPath <> hls.data.stop then return false
    finishLiveTestRequest(stopped)
    ' A timer fire queued before Back must not restart the closed stream.
    retryVideoSource()
    m.video.state = "stopped"
    m.video.errorCode = 0
    m.video.errorInfo = invalid
    return not m.busy and not m.video.visible and not m.playbackAlert.visible and m.stopPath = ""
end function

function testEarlyFinish(cached as Object, hls as Object, stopped as Object) as Boolean
    openHome()
    finishLiveTestRequest({status:200,data:cached})
    title = cached.movies[0]
    playItem(title)
    finishLiveTestRequest(hls)
    m.video.state = "finished"
    videoState()
    if m.started or m.video.visible or m.videoLoader.visible or m.retrySource <> invalid then return false
    if not m.busy or m.operation <> "provider-stop" or m.task.stopPath <> hls.data.stop then return false
    if not m.playbackAlert.visible or m.retryTitle = invalid or m.retryTitle.id <> title.id then return false
    if Instr(1,m.top.findNode("alertBody").text,"terminou") = 0 then return false
    if not onKeyEvent("OK", true) or not m.playbackAlert.visible or m.operation <> "provider-stop" then return false
    finishLiveTestRequest(stopped)
    if not onKeyEvent("OK", true) or m.playbackAlert.visible or m.operation <> "provider-play" then return false
    if not m.busy or m.playingItem.id <> title.id then return false
    finishLiveTestRequest({status:404})
    if not m.playbackAlert.visible or m.retryTitle <> invalid or m.busy then return false
    if not onKeyEvent("OK", true) or m.playbackAlert.visible or m.busy then return false
    m.video.state = "stopped"
    return not m.video.visible and not m.videoLoader.visible
end function

function testVodBookmarks(cached as Object) as Boolean
    openHome()
    finishLiveTestRequest({status:200,data:cached})
    item = {id:"92345678-1234-1234-1234-123456789012",kind:"series",title:"Capítulo 2",seriesTitle:"Minha Série",season:1,episode:2}
    media = {status:200,data:{type:"mp4",url:"/api/provider/items/"+item.id+"/media",resumeAt:95}}
    playItem(item, true)
    finishLiveTestRequest(media)
    if m.video.content.PlayStart = 95 then return false
    if validPlaybackTime(invalid) or validPlaybackTime("95") or validPlaybackTime(-1) then return false

    ' An HTTP denial must not trigger another media request or a conversion.
    m.video.errorInfo = {category:"http",errcode:2,httpStatusCode:403}
    playbackFailure()
    if m.video.visible or m.busy or m.converted or m.retrySource <> invalid or m.retryTitle <> invalid then return false
    if not m.playbackAlert.visible or not onKeyEvent("play", true) then return false
    if m.playbackAlert.visible or m.busy then return false
    m.video.errorInfo = invalid
    playItem(item)
    finishLiveTestRequest(media)
    if m.video.content.PlayStart <> 95 then return false
    m.video.state = "playing"
    m.video.duration = 1800
    m.video.position = 1790
    m.nextEpisode = {id:"92345678-1234-1234-1234-123456789013",kind:"series",title:"Capítulo 3",seriesTitle:"Minha Série",season:1,episode:3}
    providerVideoState()
    updateUpNext()
    if not m.countingNext or m.top.findNode("nextBar").width <> 147 then return false
    m.video.position = 120
    updateUpNext()
    if m.nextHint.visible then return false
    m.video.position = invalid
    m.progressTimer.control = "stop"
    m.progressWrites = []
    m.progressTask = {result:{status:200},unobserveField:fakeUnobserve}
    savePosition(false)
    if m.progressWrites.Count() <> 0 then return false
    m.video.position = 120
    savePosition(false)
    if m.progressWrites.Count() <> 1 then return false
    m.progressPoint = m.progressWrites.Shift()
    progressWritten()
    if m.home.continueWatching.Count() <> 1 or m.home.continueWatching[0].id <> item.id or m.home.continueWatching[0].resumeAt <> 120 then return false

    ' A finished Video may clear timing fields before notifying the scene.
    m.progressTask = {result:{status:200},unobserveField:fakeUnobserve}
    m.video.position = invalid
    m.video.duration = 0
    m.video.state = "finished"
    m.autoNext = false
    finishEpisode()
    if m.nextEpisode <> invalid then return false
    m.autoNext = true
    if m.video.visible or m.busy or m.refreshProgressHome <> true then return false
    if m.progressWrites.Count() <> 1 or not m.progressWrites[0].completed or m.progressWrites[0].duration <> 1800 then return false
    m.progressPoint = m.progressWrites.Shift()
    progressWritten()
    if m.home.continueWatching.Count() <> 0 or not m.busy or m.operation <> "provider-home" then return false
    finishLiveTestRequest({status:200,data:cached})
    return not m.busy and not m.video.visible
end function

' Only the test harness calls this: startRequest records the requested operation
' and the test drives requestFinished with the mock response.
sub finishLiveTestRequest(result as Object)
    if not m.busy or m.task = invalid
        print "FAIL missing synthetic request"
        return
    end if
    m.task.result = result
    requestFinished()
end sub

function fakeVideoAgent(agent as Object) as Boolean
    return agent <> invalid
end function

function fakeVideoFocus(focused as Boolean) as Boolean
    return focused
end function

sub fakeUnobserve(field as String)
end sub
