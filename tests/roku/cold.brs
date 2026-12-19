function stepTest(phase as Integer) as Boolean
    if m.busy then return false
    if phase = 0
        if not m.loginPrompt or not m.menu.visible or m.pendingLink = invalid then return false
        if m.launched or m.token <> "" or m.video.visible then return false
        if m.top.findNode("subscriptionContact").visible then return false
        providerResult({status:200,token:String(64,"a"),data:{ok:true}},"provider-login")
    else if phase = 1
        if m.loginPrompt or not m.launched or m.pendingLink <> invalid then return false
        if m.playingItem = invalid or m.playingItem.title <> "Capítulo 1" then return false
        if m.homeList.content.GetChildCount() <> 4 or m.selected.title <> "Capítulo 1" then return false
        m.top.launchRequest = {mediaType:"movie",contentId:"https://untrusted.test/path"}
    else if phase = 2
        if m.video.visible or not m.showHome or m.activeLink <> invalid then return false
        if m.playingItem.title <> "Capítulo 1" then return false
        print "ROKU_COLD_OK"
    end if
    return true
end function
