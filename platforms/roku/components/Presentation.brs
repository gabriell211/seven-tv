' Keep the account bookmark separate from the folder so list actions target the right ID.
function resumeItem(item as Dynamic) as Dynamic
    if type(item) <> "roAssociativeArray" or item.kind = "live" then return invalid
    if type(m.home) <> "roAssociativeArray" or type(m.home.continueWatching) <> "roArray" then return invalid
    folder = isSeriesFolder(item)
    for each point in m.home.continueWatching
        if type(point) = "roAssociativeArray" and point.kind = item.kind and not isSeriesFolder(point)
            matches = point.id = item.id
            if folder then matches = point.seriesTitle = item.seriesTitle
            if matches and validItemId(point.id) and GetInterface(point.title, "ifString") <> invalid
                if validPlaybackTime(point.resumeAt) and point.resumeAt > 0
                    if point.duration = invalid then return point
                    if validPlaybackTime(point.duration) and point.resumeAt < point.duration - 1 then return point
                end if
            end if
        end if
    end for
    return invalid
end function

function progressPercent(item as Object) as Integer
    point = resumeItem(item)
    if point = invalid or point.duration = invalid then return 0
    percent = Int(100 * point.resumeAt / point.duration)
    if percent < 1 then return 1
    return percent
end function

function episodeLabel(item as Object) as String
    if item.kind <> "series" then return ""
    if GetInterface(item.season, "ifInt") = invalid or GetInterface(item.episode, "ifInt") = invalid then return ""
    return "T" + item.season.ToStr() + " E" + item.episode.ToStr()
end function

function progressLabel(point as Object) as String
    seconds = Int(point.resumeAt)
    elapsed = seconds.ToStr() + " s"
    if seconds >= 60 then elapsed = Int(seconds / 60).ToStr() + " min"
    if point.duration <> invalid
        remaining = Int((point.duration - seconds + 59) / 60)
        if remaining = 1 then return "Falta 1 min"
        return "Faltam " + remaining.ToStr() + " min"
    end if
    return "Retomar em " + elapsed
end function

function itemMeta(item as Object) as String
    point = resumeItem(item)
    if point <> invalid
        label = episodeLabel(point)
        if label <> "" then return label + "  ·  " + progressLabel(point)
        return progressLabel(point)
    end if
    label = episodeLabel(item)
    if isSeriesFolder(item) and GetInterface(item.episodeCount, "ifInt") <> invalid
        label = item.episodeCount.ToStr() + " episódios"
        if item.episodeCount = 1 then label = "1 episódio"
    end if
    if GetInterface(item.category, "ifString") <> invalid and item.category <> ""
        if label <> "" then label = label + "  ·  "
        label = label + item.category
    end if
    return label
end function

function watchLabel(item as Object) as String
    point = resumeItem(item)
    if point <> invalid
        label = episodeLabel(point)
        if label <> "" then return "Continuar " + label
        return "Continuar"
    end if
    if isSeriesFolder(item) then return "Reproduzir"
    return "Assistir agora"
end function

sub layoutDetails(expanded as Boolean)
    pane = m.top.findNode("detailPane")
    m.expanded = expanded
    pane.visible = expanded
    if not expanded then return
    art = m.top.findNode("detailArt")
    title = m.top.findNode("detailTitle")
    meta = m.top.findNode("detailCategory")
    synopsis = m.top.findNode("detailSynopsis")
    pane.translation = [250, 94]
    m.top.findNode("detailBackdrop").width = 970
    art.translation = [596, 31]
    art.width = 344
    art.height = 504
    title.translation = [32, 28]
    title.width = 530
    title.height = 84
    title.font = "font:LargeBoldSystemFont"
    meta.translation = [32, 120]
    meta.width = 532
    synopsis.translation = [32, 166]
    synopsis.width = 532
    synopsis.height = 140
    m.detailActions.translation = [32, 322]
    m.detailActions.itemSize = [504, 50]
    m.top.findNode("homePanel").visible = false
    if not homeMode()
        m.grid.visible = false
        m.channelList.visible = false
        m.categories.visible = false
        m.catalogFilter.visible = false
        m.pagingActions.visible = false
        for each id in ["categoryPanel","categoryTitle","catalogTitle","pageInfo"]
            m.top.findNode(id).visible = false
        end for
        m.top.findNode("catalogStatus").translation = [251, 666]
        m.top.findNode("catalogStatus").width = 962
        m.top.findNode("sectionHint").text = "Voltar ao catálogo"
    end if
end sub

sub closeHomeDetails()
    if not m.expanded then return
    cancelDetails()
    layoutDetails(false)
    if homeMode()
        m.top.findNode("homePanel").visible = true
        if m.homePreferHero then m.heroActions.SetFocus(true) else m.homeList.SetFocus(true)
    else
        layoutCatalog()
        if m.catalogAsList
            m.channelList.jumpToItem = m.selectedIndex
            m.channelList.SetFocus(true)
        else
            m.grid.jumpToItem = m.selectedIndex
            m.grid.SetFocus(true)
        end if
    end if
end sub

sub watchTitle(item as Object)
    if m.busy or not validItemId(item.id) then return
    closeHomeDetails()
    point = resumeItem(item)
    if point <> invalid
        playItem(point)
    else if isSeriesFolder(item)
        m.selected = item
        m.selectedId = item.id
        m.playFirst = true
        m.cancelPlay = false
        m.firstAvailable = false
        startRequest("provider-episodes")
    else if item.kind = "live" and liveMode()
        queueLiveChannel(item)
    else
        playItem(item)
    end if
end sub

function validLibraryEntry(item as Dynamic) as Boolean
    if type(item) <> "roAssociativeArray" then return false
    if GetInterface(item.title, "ifString") = invalid or item.title.Trim() = "" then return false
    return validItemId(item.id) and (item.kind = "movies" or item.kind = "series" or item.kind = "live")
end function
