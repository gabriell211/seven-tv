function stepTest(phase as Integer) as Boolean
    if m.busy then return false
    if phase = 0
        if not m.top.findNode("library").visible then return false
        if m.top.findNode("detailTitle").text <> "Minha Série" then return false
        if m.detailActions.content.GetChild(0).title <> "Reproduzir" then return false
        chooseDetail(1)
    else if phase = 1
        if m.categoryValues.Count() <> 3 or m.catalogItems.Count() <> 2 then return false
        chooseCategory(2)
    else if phase = 2
        if m.selected.title <> "Capítulo 2" then return false
        returnToSeries()
    else if phase = 3
        if m.selected.title <> "Minha Série" or m.folderId <> "" then return false
        chooseDetail(0)
    else if phase = 4
        if m.playingItem.title <> "Capítulo 1" then return false
        if m.top.findNode("catalogStatus").text <> "A fonte recusou este título." then return false
        url = "/api/provider/items/" + m.playingItem.id + "/media"
        media = playbackContent({url:url,type:"mp4",resumeAt:12})
        if media.url <> m.origin + url + "?attempt=" + m.attempt or media.playStart <> 12 then return false
        stream = "/api/provider/streams/12345678-1234-1234-1234-123456789012/index.m3u8"
        hls = playbackContent({url:stream,type:"hls"})
        if hls.url <> m.origin + stream or hls.streamFormat <> "hls" then return false
        m.format = "mp4"
        playbackFailure()
    else if phase = 5
        if not m.converted then return false
        if m.storeBuild
            if not m.launched then return false
            if libraryKey("back") then return false
            m.top.launchRequest = {mediaType:"episode",contentId:"22345678-1234-1234-1234-123456789012"}
        end if
    else if phase = 6
        if m.storeBuild
            if m.playingItem.id <> "22345678-1234-1234-1234-123456789012" then return false
            if m.selected.title <> "Minha Série" then return false
        end if
        chooseNavigation(11)
    else if phase = 7
        if m.storeBuild and m.top.findNode("subscriptionContact").visible then return false
        if m.token <> "" or not m.menu.visible then return false
        if m.menu.content.GetChild(1).title <> "Infinity 222" then return false
        providerResult({status:503}, "provider-session")
        if not m.menu.visible or m.retry <> "provider-session" then return false
        m.timer.control = "stop"
        m.retry = ""
        providerResult({status:401}, "provider-session")
        if m.menu.content.GetChild(1).title <> "Infinity 222" then return false
        pageResult("provider-home",{status:200,data:{state:"error",total:0}})
        if m.top.findNode("library").visible or not m.menu.visible then return false
    end if
    return true
end function
