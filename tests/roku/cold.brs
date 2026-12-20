function stepTest(phase as Integer) as Boolean
    if m.busy then return false
    if phase = 0
        if not m.loginPrompt or not m.menu.visible or m.pendingLink = invalid then return false
        if m.launched or m.token <> "" or m.video.visible then return false
        if m.top.findNode("subscriptionContact").visible then return false
        if m.menu.content.GetChildCount() <> 3 or m.items[2].action <> "$link" then return false
        m.sourceId = "infinity222"
        providerResult({status:503,data:{}},"provider-login")
        if Instr(1,m.status.text,"código") = 0 or not m.menu.HasFocus() then return false
        providerResult({status:401,data:{ok:false}},"provider-link")
        if m.token <> "" or not m.menu.visible or m.pendingLink = invalid then return false
        if Instr(1,m.status.text,"expirado") = 0 then return false
        submitRokuCode("bad")
        if m.busy or m.rokucode <> "" then return false
        submitRokuCode("01234 56789")
        if not m.busy or m.rokucode <> "" or m.operation <> "provider-link" then return false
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
