function testContentAuth(content as Object, expected as String) as Boolean
    if content.HttpHeaders <> invalid and content.HttpHeaders.Count() > 0 then return false
    if expected = "" then return content.HttpCookies = invalid or content.HttpCookies.Count() = 0
    if content.HttpCookies = invalid or content.HttpCookies.Count() <> 1 then return false
    return content.HttpCookies[0] = expected and Instr(1, content.url, m.token) = 0
end function

function testDismissAlert(key as String) as Boolean
    if not m.playbackAlert.visible or m.top.findNode("alertBody").text = "" then return false
    if not onKeyEvent(key, true) then return false
    return not m.playbackAlert.visible and m.retryTitle = invalid and not m.busy and m.homeList.HasFocus()
end function

function stepTest(phase as Integer) as Boolean
    if m.busy then return false
    if phase = 0
        if not m.top.findNode("library").visible or not m.top.findNode("homePanel").visible then return false
        if m.homeList.content.GetChildCount() <> 4 then return false
        if m.homeList.content.GetChild(0).title <> "Continuar assistindo" then return false
        if m.homeList.content.GetChild(1).title <> "Canais em destaque" then return false
        if m.homeList.content.GetChild(2).title <> "Filmes em destaque" then return false
        if m.homeList.content.GetChild(3).title <> "Séries em destaque" then return false
        if m.homeList.content.GetChild(2).GetChild(0).HDPosterUrl <> "pkg:/icon.png" then return false
        if m.homeList.content.GetChild(3).GetChild(0).HDPosterUrl <> m.origin + "/api/provider/items/12345678-1234-1234-1234-123456789012/art" then return false
        if m.homeSlides.Count() <> 1 or m.top.findNode("heroTitle").text <> "Minha Série" then return false
        if not m.heroActions.HasFocus() or m.nav.content.GetChildCount() <> 9 then return false
        syncNavigation()
        if m.nav.opacity <> 0 or m.top.findNode("navBackdrop").visible then return false
        if not onKeyEvent("left", true) or not m.nav.HasFocus() then return false
        syncNavigation()
        if m.nav.opacity <> 1 or not m.top.findNode("navBackdrop").visible then return false
        if not onKeyEvent("right", true) or not m.heroActions.HasFocus() then return false
        if collectionKind("kids") <> "movies" or collectionKind("sports") <> "live" then return false
        if collectionKind("favorites") <> "" or collectionKind("watchlist") <> "" then return false
        if m.top.findNode("detailPane").visible then return false
        if not onKeyEvent("right", true) or m.heroButton <> 1 then return false
        if not onKeyEvent("OK", true) or not m.expanded or not m.detailActions.HasFocus() then return false
        if not onKeyEvent("back", true) or m.expanded or not m.heroActions.HasFocus() then return false
        if not onKeyEvent("down", true) or not m.homeList.HasFocus() then return false
        if m.homePreferHero or not m.top.findNode("rowHint").visible then return false
        if m.detailCommands[1] <> "restart" or m.detailCommands[2] <> "favorites" or m.detailCommands[3] <> "watchlist" then return false
        if progressPercent(m.selected) <> 25 then return false
        noCover = {title:"Sem capa",id:"32345678-1234-1234-1234-123456789012",kind:"movies"}
        if homeSlides({continueWatching:[noCover],movies:[noCover]}).Count() <> 1 then return false
        selectHomeItem([0,0], true)
        if not m.expanded or not m.top.findNode("detailPane").visible then return false
        if not libraryKey("back") or m.expanded or not m.homeList.HasFocus() then return false
        if not libraryKey("up") or not m.heroActions.HasFocus() or m.heroButton <> 0 then return false
        if not libraryKey("down") or m.homePreferHero then return false
        selectHomeItem([3,0], false)
        if m.top.findNode("detailTitle").text <> "Minha Série" then return false
        pageResult("provider-home", {status:503})
        if not m.top.findNode("homePanel").visible or m.retry <> "provider-home" or m.selected.title <> "Minha Série" then return false
        m.timer.control = "stop"
        m.retry = ""
        pageResult("provider-home", {status:200,data:{state:"loading",total:0}})
        if m.homeRows[3].Count() <> 1 or not m.top.findNode("homePanel").visible then return false
        m.timer.control = "stop"
        m.retry = ""
        cached = m.home
        partial = {state:"loading",total:1,channels:cached.channels,movies:cached.movies,series:cached.series,continueWatching:cached.continueWatching}
        pageResult("provider-home", {status:200,data:partial})
        if m.homeRows[3].Count() <> 1 or m.top.findNode("catalogStatus").text <> "Atualizando sua biblioteca..." then return false
        m.timer.control = "stop"
        m.retry = ""
        empty = {state:"ready",total:0,channels:[],movies:[],series:[],continueWatching:[]}
        pageResult("provider-home", {status:200,data:empty})
        if m.homeList.content.GetChildCount() <> 0 or m.selected <> invalid then return false
        if m.top.findNode("heroTitle").text <> "Sua biblioteca" then return false
        onlySeries = {state:"ready",total:1,channels:[],movies:[],series:cached.series,continueWatching:[]}
        pageResult("provider-home", {status:200,data:onlySeries})
        if m.homeList.content.GetChildCount() <> 1 or m.homeRowKeys[0] <> "series" then return false
        if m.selected.title <> "Minha Série" then return false
        pageResult("provider-home", {status:200,data:cached})
        selectHomeItem([3,0], false)
        if m.selected.title <> "Minha Série" then return false
        pageResult("provider-home", {status:200,data:{state:"ready",total:1}})
        if m.homeRows[3].Count() <> 1 or m.retry <> "provider-home" then return false
        m.timer.control = "stop"
        m.retry = ""
        if m.detailActions.content.GetChild(0).title <> "Continuar T1 E1" then return false
        if m.detailCommands[1] <> "episodes" or m.detailCommands[2] <> "favorites" then return false
        original = m.home.continueWatching
        later = {id:"22345678-1234-1234-1234-123456789012",kind:"series",title:"Capítulo 2",seriesTitle:"Minha Série",season:2,episode:1,resumeAt:40,duration:1200}
        m.home.continueWatching = [invalid, {id:"bad",kind:"series",seriesTitle:"Minha Série"}, later]
        if resumeItem(m.selected).id <> later.id or watchLabel(m.selected) <> "Continuar T2 E1" then return false
        if resumeItem(original[0]) <> invalid then return false
        later.duration = 40
        if resumeItem(m.selected) <> invalid or watchLabel(m.selected) <> "Reproduzir" then return false
        m.home.continueWatching = original
        print "ROKU_HOME_FOCUS_OK"
        chooseDetail(1)
    else if phase = 1
        if m.categoryValues.Count() <> 3 or m.catalogItems.Count() <> 2 then return false
        chooseCategory(2)
    else if phase = 2
        if m.selected.title <> "Capítulo 2" then return false
        returnToSeries()
    else if phase = 3
        if m.selected.title <> "Minha Série" or m.folderId <> "" then return false
        if m.homeFocus[0] <> 3 or m.homeFocus[1] <> 0 or not m.top.findNode("homePanel").visible then return false
        showVideoLoader(true)
        if not m.videoLoader.visible then return false
        m.loaderFrame = 7
        advanceWater()
        if m.loaderFrames.translation[0] <> 0 or m.loaderFrames.translation[1] <> -96 then return false
        m.loaderFrame = 47
        advanceWater()
        if m.loaderFrame <> 0 then return false
        showVideoLoader(false)
        chooseDetail(0)
    else if phase = 4
        if m.playingItem.title <> "Capítulo 1" or m.videoLoader.visible then return false
        if m.top.findNode("catalogStatus").text <> "A fonte recusou este título." then return false
        if m.retryTitle <> invalid or not testDismissAlert("OK") then return false
        url = "/api/provider/items/" + m.playingItem.id + "/media"
        media = playbackContent({url:url,type:"mp4",resumeAt:12})
        if media.url <> m.origin + url + "?attempt=" + m.attempt or media.playStart <> 12 then return false
        vodItem = m.playingItem
        m.playingItem = {id: vodItem.id, kind: "live", title: vodItem.title}
        liveMp4 = playbackContent({url:url,type:"mp4",resumeAt:12})
        m.playingItem = vodItem
        if liveMp4.url <> m.origin + url or liveMp4.live <> true then return false
        m.retryAt = 47
        retried = playbackContent({url:url,type:"mp4",resumeAt:12})
        if retried.PlayStart <> 47 then return false
        m.retryAt = invalid
        stream = "/api/provider/streams/12345678-1234-1234-1234-123456789012/index.m3u8"
        stopRoute = "/api/provider/streams/12345678-1234-1234-1234-123456789012/stop"
        hls = playbackContent({url:stream,type:"hls",stop:stopRoute})
        if hls.url <> m.origin + stream or hls.streamFormat <> "hls" then return false
        expected = mediaCookie(m.origin, m.token)
        if expected.domain <> Mid(m.origin, 9) or expected.path <> "/" or expected.secure <> true or expected.value <> m.token then return false
        if mediaCookie("http://outside.invalid", m.token) <> invalid or mediaCookie(m.origin, "bad-token") <> invalid then return false
        if mediaCookieMatches([], expected) or not mediaCookieMatches([expected], expected) then return false
        if mediaCookieMatches([{domain:"outside.invalid",path:"/",name:expected.name,value:expected.value}], expected) then return false
        cookie = "dom=" + Mid(m.origin,9) + ";path=/;name=__Host-seven_tv_provider;val=" + m.token + ";"
        if not testContentAuth(media, cookie) or not testContentAuth(liveMp4, cookie) then return false
        if not testContentAuth(hls, cookie) or not testContentAuth(retried, cookie) then return false
        if not testContentAuth(playbackContent({url:url,type:"mp4"}, false), "") then return false
        if not testContentAuth(playbackContent({url:"https://outside.invalid"+url,type:"mp4"}), "") then return false
        if not testContentAuth(playbackContent({url:stream,type:"hls",stop:"/wrong/stop"}), "") then return false
        savedToken = m.token
        m.token = ""
        missing = playbackContent({url:url,type:"mp4"})
        m.token = savedToken
        if not testContentAuth(missing, "") then return false
        ' Synthetic successful API responses: inspect the bound Video ContentNode, not network playback.
        m.video.UnobserveField("state")
        playbackResult({status:200,data:{url:url,type:"mp4",resumeAt:12}}, false)
        if not m.video.visible or m.video.content.url <> media.url or m.video.content.PlayStart <> 12 then return false
        if not testContentAuth(m.video.content, cookie) then return false
        detachVideo()
        if m.homeFocus[0] <> 3 or m.selected.title <> "Minha Série" or not m.homeList.HasFocus() then return false
        playbackResult({status:200,data:{url:stream,type:"hls",stop:stopRoute}}, true)
        if not m.video.visible or m.video.content.url <> hls.url or m.stopPath <> stopRoute then return false
        if not testContentAuth(m.video.content, cookie) then return false
        detachVideo()
        m.stopPath = ""
        m.video.ObserveField("state", "videoState")
        if m.homeFocus[0] <> 3 or m.selected.title <> "Minha Série" or not m.homeList.HasFocus() then return false
        if playbackRequestNotice({status:503,data:{code:"play_busy"}}) <> "Servidor ocupado. Tente mais tarde." then return false
        if safeErrorCode(invalid) <> 0 or safeErrorCode("invalid") <> 0 or safeErrorCode(1000000) <> 0 then return false
        failure = videoFailureNotice("player",5,{category:"http",errcode:401,dbgmsg:"DO NOT PRINT"},true)
        if failure.code <> 401 or failure.category <> "http" or failure.message <> "Sessão de reprodução recusada (401). Entre na conta novamente." then return false
        if nativeHttpStatus(invalid) <> 0 or nativeHttpStatus({errcode:2}) <> 0 then return false
        if nativeHttpStatus({statusCode:503}) <> 503 or nativeHttpStatus({httpStatus:429}) <> 429 then return false
        if nativeHttpStatus({dbgmsg:"HTTP/1.1 403 Forbidden"}) <> 403 then return false
        if nativeHttpStatus({dbgmsg:"status 4012"}) <> 0 then return false
        httpFailure = videoFailureNotice("player",2,{category_name:"http",httpStatusCode:401,dbgmsg:"DO NOT PRINT"},false)
        if httpFailure.code <> 401 or httpFailure.message <> failure.message then return false
        nativeFailure = videoFailureNotice("player",2,{category:"http",errcode:2,dbgmsg:"DO NOT PRINT"},false)
        if nativeFailure.code <> 2 or Instr(1,nativeFailure.message,"Roku 2") = 0 then return false
        if Instr(1,nativeFailure.message,"HTTP") <> 0 or Instr(1,nativeFailure.message,"DO NOT PRINT") <> 0 then return false
        unknown = videoFailureNotice("player",1,{category:"sensitive"},false)
        if unknown.category <> "player" or unknown.message <> "Sessão de mídia não confirmada. Tente de novo." then return false
        m.format = "hls"
        playbackFailure("timeout")
        if m.top.findNode("alertBody").text <> "Tempo limite de reprodução. Tente de novo." then return false
        if m.retryTitle = invalid or not testDismissAlert("back") then return false
        if m.homeFocus[0] <> 3 or m.selected.title <> "Minha Série" then return false
        layoutLiveVideo(true)
        if m.video.width <> 475 or m.video.height <> 267 or m.video.translation[0] <> 750 then return false
        m.liveInline = true
        showVideoLoader(true)
        if m.videoLoader.translation[0] <> 750 or m.loaderShade.width <> 475 then return false
        showVideoLoader(false)
        m.liveInline = false
        layoutLiveVideo(false)
        if m.video.width <> 1280 or m.video.height <> 720 or m.video.translation[0] <> 0 then return false
        renderLiveControls()
        if m.liveControls.content.GetChildCount() <> 6 then return false
        if m.liveControls.content.GetChild(0).title <> "Pausar" then return false
        if m.liveControls.content.GetChild(1).title <> "Tela cheia" then return false
        if m.liveControls.content.GetChild(2).title <> "Ir ao vivo" then return false
        if m.liveControls.content.GetChild(5).title <> "Parar transmissão" then return false
        print "ROKU_MEDIA_OK"
        m.format = "mp4"
        playbackFailure()
    else if phase = 5
        if m.testProgress = invalid
            if not testDismissAlert("back") then return false
            m.testProgress = true
            realVideo = m.video
            m.video = {state:"paused",position:35,duration:1800}
            m.format = "mp4"
            m.started = true
            m.firstPosition = true
            m.previousPosition = 35
            savePosition(false)
            if m.progressTask <> invalid then print "FAIL saved a seek without playback"
            m.video.position = 37
            savePosition(false)
            m.video.position = 45
            savePosition(false)
            m.video.position = 50
            savePosition(false)
            if m.progressWrites.Count() <> 1 or m.progressWrites[0].position <> 50 then print "FAIL queued progress"
            m.video = realVideo
            return false
        end if
        if m.progressTask <> invalid or m.progressWrites.Count() <> 0 then return false
        if m.testAdvance = invalid
            if not m.converted then return false
            m.testAdvance = true
            m.started = true
            m.format = "hls"
            m.stopPath = "/api/provider/streams/" + m.playingItem.id + "/stop"
            m.nextEpisode = {id:"32345678-1234-1234-1234-123456789012",kind:"series",title:"Capítulo 3",seriesTitle:"Minha Série",season:2,episode:1}
            finishEpisode()
            if m.operation <> "provider-stop" then print "FAIL release before autoplay"
            return false
        end if
        if m.testSkip = invalid
            if m.playingItem.title <> "Capítulo 3" or not m.fromStart or m.nextEpisode <> invalid then return false
            if not testDismissAlert("left") then return false
            m.testSkip = true
            m.format = "mp4"
            m.video.visible = true
            showNextHint(false)
            if m.nextHint.visible or onKeyEvent("down",true) then print "FAIL no next"
            m.nextEpisode = {id:"42345678-1234-1234-1234-123456789012",kind:"series",title:"Capítulo 4",seriesTitle:"Minha Série",season:2,episode:2}
            showVideoLoader(true)
            showNextHint(false)
            if not m.nextHint.visible or not onKeyEvent("down",true) then print "FAIL manual skip"
            if m.nextHint.visible or m.video.visible or m.nextEpisode <> invalid then print "FAIL old video"
            if not onKeyEvent("down",true) then print "FAIL repeated skip"
            released = onKeyEvent("down",false)
            return false
        end if
        if m.playingItem.title <> "Capítulo 4" or not m.fromStart or m.nextEpisode <> invalid then return false
        if m.operation <> "provider-play" then return false
        if not testDismissAlert("back") then return false
        content = playbackContent({type:"mp4",url:"/media",resumeAt:20})
        if content.PlayStart = 20 then return false
        m.nextEpisode = {id:"42345678-1234-1234-1234-123456789012"}
        endPlayback(false)
        if m.nextEpisode <> invalid then return false
        if m.homeFocus[0] <> 3 or m.selected.title <> "Minha Série" then return false
        if m.storeBuild
            if not m.launched then return false
            if libraryKey("back") then return false
            m.top.launchRequest = {mediaType:"episode",contentId:"22345678-1234-1234-1234-123456789012"}
        end if
    else if phase = 6
        if m.storeBuild
            if m.playingItem.id <> "22345678-1234-1234-1234-123456789012" then return false
            if m.selected.title <> "Minha Série" then return false
            if not testDismissAlert("back") then return false
        end if
        chooseNavigation(8)
        if not m.settingsOpen or not m.settingsActions.HasFocus() then return false
        chooseSetting(2)
        if m.autoNext then return false
        chooseSetting(2)
        if not m.autoNext then return false
        chooseSetting(3)
    else if phase = 7
        if m.storeBuild and m.top.findNode("subscriptionContact").visible then return false
        if m.token <> "" or not m.menu.visible then return false
        if m.menu.content.GetChild(0).title <> "Infinity" or m.menu.content.GetChild(1).title <> "Digital" then return false
        providerResult({status:503}, "provider-session")
        if not m.menu.visible or m.retry <> "provider-session" then return false
        m.timer.control = "stop"
        m.retry = ""
        providerResult({status:401}, "provider-session")
        if m.menu.content.GetChild(0).title <> "Infinity" or m.menu.content.GetChild(1).title <> "Digital" then return false
        pageResult("provider-home",{status:200,data:{state:"error",total:0}})
        if m.top.findNode("library").visible or not m.menu.visible then return false
    end if
    return true
end function
