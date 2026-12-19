' Orchestration test: a fake Video and synchronous API response delivery keep
' network and decoder behavior out of this test. The normal scene test binds
' ContentNode on the real Video node separately.
function stepTest(phase as Integer) as Boolean
    if m.busy or not m.homeReady then return false
    m.testLive = true
    m.video.UnobserveField("state")
    m.video = {visible:false,state:"stopped",control:"stop",position:0,duration:0,errorCode:0,errorInfo:invalid,content:invalid,setHttpAgent:fakeVideoAgent,setFocus:fakeVideoFocus}
    cached = m.home
    channels = [{id:"52345678-1234-1234-1234-123456789012",kind:"live",title:"Canal HLS"},{id:"62345678-1234-1234-1234-123456789012",kind:"live",title:"Canal MP4"}]
    catalog = {status:200,data:{items:channels,state:"ready",total:2,groups:[]}}
    stream = "/api/provider/streams/72345678-1234-1234-1234-123456789012"
    hls = {status:200,data:{type:"hls",url:stream+"/index.m3u8",stop:stream+"/stop"}}
    mp4 = {status:200,data:{type:"mp4",url:"/api/provider/items/"+channels[1].id+"/media"}}
    stopped = {status:200,data:{ok:true}}
    chooseNavigation(1)
    finishLiveTestRequest(catalog)
    if not liveMode() or m.catalogItems.Count() <> 2 then return false
    queueLiveChannel(channels[0])
    finishLiveTestRequest(hls)
    if not m.video.visible or not m.liveInline or m.format <> "hls" or m.stopPath <> stream+"/stop" then return false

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
    finishLiveTestRequest(stopped)
    if m.operation <> "provider-play" or m.playingItem.id <> channels[1].id then return false
    finishLiveTestRequest(mp4)
    if not m.video.visible or m.format <> "mp4" or m.stopPath <> "" or m.liveStreamId <> "" then return false

    ' Direct MP4 has no HLS status route; timeout reconnects once and error ends it.
    m.liveGuideTask = {unobserveField:fakeUnobserve}
    startLiveMonitoring()
    if m.top.findNode("liveState").text <> "Em reprodução" or m.liveStatusTask <> invalid then return false
    onVideoDeadline()
    if m.liveReconnects <> 1 or m.operation <> "provider-play" then return false
    finishLiveTestRequest(mp4)
    playbackFailure("player")
    if m.video.visible or m.pendingLive <> invalid or m.liveReconnects <> 1 or m.busy then return false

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
    m.pendingLive = channels[0]
    m.pendingLink = {home:true}
    completeLiveStop({status:503})
    if m.pendingLive <> invalid or m.pendingLink <> invalid or m.busy then return false
    print "ROKU_LIVE_FLOW_OK"
    return true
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
