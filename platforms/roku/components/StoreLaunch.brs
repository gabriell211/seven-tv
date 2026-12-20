sub initLaunch(config as Object)
    m.storeBuild = (config.store = true)
    m.playFirst = false
    m.loginPrompt = false
    m.launched = false
    m.pendingLink = invalid
    m.activeLink = invalid
    m.analytics = invalid
    if not m.storeBuild then return
    m.analytics = CreateObject("roSGNode", "Roku_Analytics:AnalyticsNode")
    if m.analytics <> invalid
        m.analytics.init = {RED: {}}
        m.global.AddFields({roku_event_dispatcher: m.analytics})
    end if
end sub

sub loginShown()
    if not m.storeBuild or m.launched or m.loginPrompt then return
    m.loginPrompt = true
    m.top.signalBeacon("AppDialogInitiate")
end sub

sub reportAuthentication()
    if m.loginPrompt
        m.top.signalBeacon("AppDialogComplete")
        m.loginPrompt = false
    end if
    if m.analytics <> invalid
        m.analytics.trackEvent = {RED: {eventName:"Roku_Authenticated"}}
    end if
end sub

sub launchComplete()
    if m.storeBuild and not m.launched
        m.top.signalBeacon("AppLaunchComplete")
        m.launched = true
    end if
end sub

sub receiveLaunch()
    if not m.storeBuild then return
    launchData = m.top.launchRequest
    if launchData = invalid then return
    if not launchData.DoesExist("contentId") and not launchData.DoesExist("mediaType") then return
    dismissPlaybackAlert()
    clearLiveTransitions()
    m.pendingLink = parseLaunch(launchData)
    if m.pendingLink = invalid
        m.pendingLink = {home:true}
    end if
    if m.retrySource <> invalid then cancelVideoRetry()
    if m.busy and (m.operation = "provider-play" or m.operation = "provider-compat" or m.playFirst) then m.cancelPlay = true
    dispatchLaunch()
end sub

sub dispatchLaunch()
    if not m.storeBuild or m.busy or not m.provider or m.token = "" then return
    if not m.top.findNode("library").visible then return
    if homeMode() and not m.homeReady then return
    if m.pendingLink <> invalid
        if m.top.dialog <> invalid
            m.top.dialog.UnobserveField("buttonSelected")
            m.top.dialog.close = true
            m.top.dialog = invalid
        end if
        closeHomeDetails()
        if m.video.visible then endPlayback(false)
        ' A previous HLS session must release its slot before opening another.
        if m.busy then return
        if not m.showHome or m.folderId <> ""
            openHome()
            return
        end if
        link = m.pendingLink
        m.pendingLink = invalid
        m.activeLink = invalid
        if link.home <> true
            m.activeLink = link
            if link.folder
                m.playFirst = true
                m.cancelPlay = false
                m.firstAvailable = false
                startRequest("provider-episodes")
            else
                playItem(link)
            end if
            return
        end if
        focusCatalog()
    end if
    if not m.video.visible
        m.activeLink = invalid
        launchComplete()
    end if
end sub
