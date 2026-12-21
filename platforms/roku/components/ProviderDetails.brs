function artworkPath(entry as Object) as String
    if GetInterface(entry.artwork, "ifString") = invalid then return "pkg:/icon.png"
    prefix = "/api/provider/items/"
    id = Mid(entry.artwork, Len(prefix) + 1, 36)
    if validItemId(id) and entry.artwork = prefix + id + "/art" then return m.origin + entry.artwork
    return "pkg:/icon.png"
end function

sub channelFocused()
    if not m.busy and m.channelList.visible and m.channelList.HasFocus() then selectLibraryTitle(m.channelList.itemFocused,false)
end sub

sub posterFocused()
    if not m.busy and m.grid.visible and m.grid.HasFocus() then selectLibraryTitle(m.grid.itemFocused,false)
end sub

sub channelSelected()
    if not m.busy and m.channelList.visible and m.channelList.HasFocus() then selectLibraryTitle(m.channelList.itemSelected,true)
end sub

sub posterSelected()
    if not m.busy and m.grid.visible and m.grid.HasFocus() then selectLibraryTitle(m.grid.itemSelected,true)
end sub

sub selectLibraryTitle(index as Integer, activate as Boolean)
    if index < 0 or index >= m.catalogItems.Count() then return
    cancelDetails()
    m.selectedIndex = index
    if m.displayedCatalog <> invalid and not homeMode() then m.displayedCatalog.index = index
    m.selected = m.catalogItems[index]
    m.selectedId = m.selected.id
    m.top.findNode("detailTitle").text = m.selected.title
    m.top.findNode("detailCategory").text = itemMeta(m.selected)
    m.top.findNode("detailSynopsis").text = ""
    if not homeMode() and not liveMode()
        m.top.findNode("pageInfo").text = m.pageLabel + "   ·   " + m.selected.title
    end if
    renderDetailActions()
    if activate
        if liveMode() and m.selected.kind = "live"
            queueLiveChannel(m.selected)
        else if m.folderId <> ""
            watchTitle(m.selected)
        else
            openDetails()
        end if
    end if
end sub

sub cancelDetails()
    if m.infoTask = invalid then return
    m.infoTask.UnobserveField("result")
    m.infoTask = invalid
end sub

sub openDetails()
    if m.selected = invalid or liveMode() then return
    layoutDetails(true)
    m.top.findNode("detailArt").uri = artworkPath(m.selected)
    m.detailActions.jumpToItem = 0
    m.detailActions.SetFocus(true)
    cancelDetails()
    task = CreateObject("roSGNode","ApiTask")
    task.operation = "provider-info"
    if m.selected.kind = "live" then task.operation = "provider-guide"
    task.origin = m.origin
    task.selectedId = m.selected.id
    task.token = m.token
    m.infoTask = task
    task.ObserveField("result","titleInfoReady")
    task.control = "RUN"
end sub

sub titleInfoReady()
    if m.infoTask = invalid or m.selected = invalid then return
    result = m.infoTask.result
    if result = invalid or m.infoTask.selectedId <> m.selected.id then return
    cancelDetails()
    if result.status = 401
        expireLiveSession()
        return
    end if
    if result.status <> 200 or type(result.data) <> "roAssociativeArray" then return
    data = result.data
    if data.favorite <> invalid then m.selected.favorite = data.favorite
    if data.listed <> invalid then m.selected.listed = data.listed
    if GetInterface(data.synopsis, "ifString") <> invalid and data.synopsis <> "" then m.top.findNode("detailSynopsis").text = data.synopsis
    if type(data.current) = "roAssociativeArray" and GetInterface(data.current.title, "ifString") <> invalid then m.top.findNode("detailSynopsis").text = "Agora  " + data.current.title
    focused = m.detailActions.itemFocused
    renderDetailActions()
    if focused >= 0 then m.detailActions.jumpToItem = focused
end sub

sub renderDetailActions()
    if m.selected = invalid then return
    actions = CreateObject("roSGNode","ContentNode")
    actions.CreateChild("ContentNode").title = watchLabel(m.selected)
    m.detailCommands = ["play"]
    if isSeriesFolder(m.selected)
        actions.CreateChild("ContentNode").title = "Episódios"
        m.detailCommands.Push("episodes")
    else if resumeItem(m.selected) <> invalid
        actions.CreateChild("ContentNode").title = "Do início"
        m.detailCommands.Push("restart")
    end if
    m.detailCommands.Push("favorites")
    m.detailCommands.Push("watchlist")
    favorite = "Favoritar"
    if m.selected.favorite = true then favorite = "Remover favorito"
    actions.CreateChild("ContentNode").title = favorite
    listed = "Minha lista"
    if m.selected.listed = true then listed = "Remover da lista"
    actions.CreateChild("ContentNode").title = listed
    m.detailActions.content = actions
end sub

sub detailSelected()
    if m.busy or m.selected = invalid then return
    chooseDetail(m.detailActions.itemSelected)
end sub

sub chooseDetail(index as Integer)
    if m.busy or m.selected = invalid or m.detailCommands = invalid then return
    if index < 0 or index >= m.detailCommands.Count() then return
    m.selectedId = m.selected.id
    command = m.detailCommands[index]
    if command = "play"
        watchTitle(m.selected)
    else if command = "restart"
        closeHomeDetails()
        playItem(m.selected, true)
    else if command = "episodes"
        closeHomeDetails()
        m.playFirst = false
        m.cancelPlay = false
        m.firstAvailable = false
        m.parentPage = {cursor: m.cursor, cursors: m.cursors, index: m.selectedIndex}
        resetPaging()
        m.series = m.selected.seriesTitle
        m.folderId = m.selected.id
        m.season = ""
        startRequest("provider-episodes")
    else
        m.saveCollection = command
        m.saveEnabled = m.selected.favorite <> true
        if command = "watchlist" then m.saveEnabled = m.selected.listed <> true
        startRequest("provider-save")
    end if
end sub

sub returnToSeries()
    if m.parentPage = invalid then return
    m.cursor = m.parentPage.cursor
    m.cursors = m.parentPage.cursors
    m.selectedIndex = m.parentPage.index
    m.series = ""
    m.folderId = ""
    m.season = ""
    m.parentPage = invalid
    loadPage()
end sub

function libraryKey(key as String) as Boolean
    if m.busy
        if key = "back" and m.operation = "provider-stop" and m.pendingLive <> invalid and m.pendingLink = invalid
            clearLiveTransitions()
            showVideoLoader(false)
            setNotice("Troca de canal cancelada.")
            return true
        end if
        if key = "back" and (m.operation = "provider-play" or m.operation = "provider-compat" or m.playFirst or (m.operation = "provider-stop" and m.nextEpisode <> invalid))
            m.nextEpisode = invalid
            showVideoLoader(false)
            m.cancelPlay = true
            setNotice("Reprodução cancelada.")
        end if
        return true
    end if
    if m.expanded
        if key = "left" or key = "back"
            focusCatalog()
        else if key = "play"
            watchTitle(m.selected)
        else
            return false
        end if
        return true
    end if
    if m.filterOpen
        if key = "left" or key = "back" or key = "right"
            closeCatalogFilter()
            return true
        end if
        return false
    end if
    if liveMode() and m.liveControls.HasFocus()
        if key = "left" or key = "back"
            m.channelList.SetFocus(true)
            return true
        end if
    end if
    if liveMode() and m.channelList.HasFocus() and key = "back" and m.video.visible and m.liveInline
        endPlayback(false)
        return true
    end if
    if key = "options" and not m.settingsOpen
        providerKeyboard("search")
        return true
    end if
    if m.settingsOpen
        if key = "back" and m.nav.HasFocus()
            chooseNavigation(0)
            return true
        else if key = "left" or key = "back"
            m.nav.SetFocus(true)
            return true
        else if key = "right" and m.nav.HasFocus()
            m.settingsActions.SetFocus(true)
            return true
        end if
        return false
    end if
    if key = "up" and m.nav.HasFocus() and m.nav.itemFocused = 0
        m.headerSearch.SetFocus(true)
        return true
    end if
    if m.headerSearch.HasFocus()
        if key = "down" or key = "left" or key = "back"
            m.nav.SetFocus(true)
            return true
        end if
        return false
    end if
    if homeMode()
        if m.heroActions.HasFocus() then return heroKey(key)
        if m.homeList.HasFocus()
            if key = "up" and m.homeFocus[0] = 0 and m.homeSlides.Count() > 0
                m.homePreferHero = true
                m.heroButton = 0
                focusCatalog()
                return true
            else if key = "play" and m.selected <> invalid
                watchTitle(m.selected)
                return true
            end if
        end if
        if key = "left"
            if m.detailActions.HasFocus()
                focusCatalog()
            else if m.homeList.HasFocus() and m.homeFocus[1] = 0
                m.nav.SetFocus(true)
            else
                return false
            end if
            return true
        else if key = "right"
            if m.nav.HasFocus()
                focusCatalog()
            else if m.homeList.HasFocus() and m.selected <> invalid and m.homeFocus[1] = m.catalogItems.Count() - 1
                openDetails()
            else
                return false
            end if
            return true
        end if
    else if m.catalogFilter.HasFocus()
        if key = "down" or key = "back"
            if m.catalogItems.Count() > 0 then focusCatalog() else m.nav.SetFocus(true)
        else if key = "left"
            m.nav.SetFocus(true)
        else if key = "up"
            m.headerSearch.SetFocus(true)
        else
            return false
        end if
        return true
    else if key = "up" and m.catalogFilter.visible
        if (m.grid.HasFocus() and m.grid.itemFocused < m.grid.numColumns) or (m.channelList.HasFocus() and m.channelList.itemFocused = 0)
            m.catalogFilter.SetFocus(true)
            return true
        end if
    end if
    if key = "play" and m.selected <> invalid and (m.grid.HasFocus() or m.channelList.HasFocus() or m.detailActions.HasFocus())
        watchTitle(m.selected)
        return true
    end if
    if key = "rev" and m.cursors.Count() > 0
        movePage("previous")
        return true
    else if key = "fwd" and m.nextCursor <> ""
        movePage("next")
        return true
    end if
    if key = "down"
        if m.channelList.HasFocus() and m.channelList.itemFocused >= m.catalogItems.Count() - 1 and m.pagingActions.visible
            m.pagingActions.SetFocus(true)
            return true
        else if m.grid.HasFocus() and m.grid.itemFocused + m.grid.numColumns >= m.catalogItems.Count() and m.pagingActions.visible
            m.pagingActions.SetFocus(true)
            return true
        end if
    end if
    if key = "up" and m.pagingActions.HasFocus() and m.pagingActions.itemFocused = 0
        focusCatalog()
        return true
    end if
    if key = "left"
        if m.liveControls.HasFocus() and liveMode()
            m.channelList.SetFocus(true)
        else if m.detailActions.HasFocus()
            focusCatalog()
        else if m.pagingActions.HasFocus()
            focusCatalog()
        else if m.channelList.HasFocus() or (m.grid.HasFocus() and m.grid.itemFocused mod m.grid.numColumns = 0)
            if m.categories.visible then m.categories.SetFocus(true) else m.nav.SetFocus(true)
        else if m.categories.HasFocus()
            m.nav.SetFocus(true)
        else
            return false
        end if
    else if key = "right"
        if m.nav.HasFocus()
            if m.categories.visible then m.categories.SetFocus(true) else focusCatalog()
        else if m.categories.HasFocus() or m.pagingActions.HasFocus()
            focusCatalog()
        else if m.channelList.HasFocus() and liveMode()
            if m.liveControls.visible then m.liveControls.SetFocus(true)
        else if m.channelList.HasFocus() or (m.grid.HasFocus() and ((m.grid.itemFocused + 1) mod m.grid.numColumns = 0 or m.grid.itemFocused = m.catalogItems.Count()-1))
            openDetails()
        else
            return false
        end if
    else if key = "back"
        if m.detailActions.HasFocus() or m.pagingActions.HasFocus()
            focusCatalog()
        else if m.folderId <> ""
            returnToSeries()
        else if m.showHome and m.storeBuild
            return false
        else if m.nav.HasFocus()
            if m.showHome then return false
            chooseNavigation(0)
        else
            m.nav.SetFocus(true)
        end if
    else
        return false
    end if
    return true
end function
