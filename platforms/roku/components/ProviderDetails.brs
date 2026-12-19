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
    if not m.busy then selectLibraryTitle(m.channelList.itemSelected,true)
end sub

sub posterSelected()
    if not m.busy then selectLibraryTitle(m.grid.itemSelected,true)
end sub

sub selectLibraryTitle(index as Integer, activate as Boolean)
    if index < 0 or index >= m.catalogItems.Count() then return
    cancelDetails()
    m.selectedIndex = index
    m.selected = m.catalogItems[index]
    m.selectedId = m.selected.id
    m.top.findNode("detailTitle").text = m.selected.title
    category = ""
    if m.selected.category <> invalid then category = m.selected.category
    m.top.findNode("detailCategory").text = category
    synopsis = ""
    if isSeriesFolder(m.selected) then synopsis = m.selected.episodeCount.ToStr() + " episódios"
    if m.selected.resumeAt <> invalid then synopsis = "Continuar de " + Int(m.selected.resumeAt / 60).ToStr() + " min"
    m.top.findNode("detailSynopsis").text = synopsis
    m.top.findNode("detailArt").uri = artworkPath(m.selected)
    renderDetailActions()
    if activate
        if m.selected.kind = "live" or m.folderId <> ""
            if liveMode() and m.selected.kind = "live" then queueLiveChannel(m.selected) else playItem(m.selected)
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
    if m.selected = invalid then return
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
    if result.status <> 200 or result.data = invalid then return
    data = result.data
    if data.favorite <> invalid then m.selected.favorite = data.favorite
    if data.listed <> invalid then m.selected.listed = data.listed
    if data.synopsis <> invalid and data.synopsis <> "" then m.top.findNode("detailSynopsis").text = data.synopsis
    if data.current <> invalid then m.top.findNode("detailSynopsis").text = "Agora  " + data.current.title
    focused = m.detailActions.itemFocused
    renderDetailActions()
    if focused >= 0 then m.detailActions.jumpToItem = focused
end sub

sub renderDetailActions()
    if m.selected = invalid then return
    actions = CreateObject("roSGNode","ContentNode")
    label = "Assistir agora"
    if m.selected.resumeAt <> invalid then label = "Continuar"
    if isSeriesFolder(m.selected) then label = "Reproduzir"
    actions.CreateChild("ContentNode").title = label
    if isSeriesFolder(m.selected) then actions.CreateChild("ContentNode").title = "Episódios"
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
    m.selectedId = m.selected.id
    if isSeriesFolder(m.selected)
        if index = 0 or index = 1
            m.playFirst = (index = 0)
            m.cancelPlay = false
            m.firstAvailable = false
            if not m.playFirst
                m.parentPage = {cursor: m.cursor, cursors: m.cursors, index: m.selectedIndex}
                resetPaging()
                m.series = m.selected.seriesTitle
                m.folderId = m.selected.id
                m.season = ""
            end if
            startRequest("provider-episodes")
            return
        end if
        index = index - 1
    end if
    if index = 0
        playItem(m.selected)
    else if index = 1 or index = 2
        m.saveCollection = "favorites"
        m.saveEnabled = m.selected.favorite <> true
        if index = 2
            m.saveCollection = "watchlist"
            m.saveEnabled = m.selected.listed <> true
        end if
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
        if key = "back" and (m.operation = "provider-play" or m.operation = "provider-compat" or m.playFirst or (m.operation = "provider-stop" and m.nextEpisode <> invalid))
            m.nextEpisode = invalid
            showVideoLoader(false)
            m.cancelPlay = true
            setNotice("Reprodução cancelada.")
        end if
        return true
    end if
    if liveMode() and m.liveControls.HasFocus() and key = "back"
        m.channelList.SetFocus(true)
        return true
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
        if key = "left" or key = "back"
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
        if m.heroActions.HasFocus()
            if key = "left" or key = "back"
                m.nav.SetFocus(true)
            else if key = "right"
                changeHero(1)
            else if key = "down" and m.heroActions.itemFocused >= m.heroActions.content.GetChildCount() - 1
                if homeHasItems(m.homeRows)
                    m.homePreferHero = false
                    selectHomeItem(m.homeFocus, false)
                    m.homeList.SetFocus(true)
                end if
            else
                return false
            end if
            return true
        end if
        if key = "up" and m.homeList.HasFocus() and m.homeList.rowItemFocused[0] = 0 and m.homeSlides.Count() > 0
            m.homePreferHero = true
            m.heroActions.SetFocus(true)
            return true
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
        else if m.grid.HasFocus() and m.grid.itemFocused >= m.catalogItems.Count() - 4 and m.pagingActions.visible
            m.pagingActions.SetFocus(true)
            return true
        end if
    end if
    if key = "left"
        if m.liveControls.HasFocus() and liveMode()
            m.channelList.SetFocus(true)
        else if m.detailActions.HasFocus()
            focusCatalog()
        else if m.pagingActions.HasFocus()
            m.categories.SetFocus(true)
        else if m.channelList.HasFocus() or (m.grid.HasFocus() and m.grid.itemFocused mod 4 = 0)
            m.categories.SetFocus(true)
        else if m.categories.HasFocus()
            m.nav.SetFocus(true)
        else
            return false
        end if
    else if key = "right"
        if m.nav.HasFocus()
            m.categories.SetFocus(true)
        else if m.categories.HasFocus() or m.pagingActions.HasFocus()
            focusCatalog()
        else if m.channelList.HasFocus() and liveMode()
            m.liveControls.SetFocus(true)
        else if m.channelList.HasFocus() or (m.grid.HasFocus() and (m.grid.itemFocused mod 4 = 3 or m.grid.itemFocused = m.catalogItems.Count()-1))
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
