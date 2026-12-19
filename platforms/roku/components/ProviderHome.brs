' All four rows share the account's existing Home response. Never cache across sessions.
sub initHome()
    m.homeList = m.top.findNode("homeList")
    m.homeList.ObserveField("rowItemFocused", "homeItemFocused")
    m.homeList.ObserveField("rowItemSelected", "homeItemSelected")
    m.homeRows = []
    m.homeRowKeys = []
    m.homeFocus = [0, 0]
    m.homePreferHero = true
    m.homeSlides = []
    m.homeSlide = 0
    m.heroActions = m.top.findNode("heroActions")
    m.heroActions.ObserveField("itemSelected", "heroItemSelected")
    m.top.findNode("heroArt").ObserveField("loadStatus", "heroArtStatus")
    m.homeReady = false
    m.renderingHome = false
end sub

function homeMode() as Boolean
    return m.showHome = true and m.folderId = ""
end function

function homeKeys() as Object
    return ["continueWatching", "channels", "movies", "series"]
end function

function homeRows(data as Dynamic) as Object
    rows = []
    keys = []
    waiting = data = invalid
    if type(data) = "roAssociativeArray" then waiting = data.state = "loading"
    for each key in homeKeys()
        row = []
        if type(data) = "roAssociativeArray"
            if type(data[key]) = "roArray"
                for each entry in data[key]
                    if type(entry) = "roAssociativeArray"
                        if validItemId(entry.id) and GetInterface(entry.title, "ifString") <> invalid
                            if entry.title <> "" then row.Push(entry)
                        end if
                    end if
                    if row.Count() >= 10 then exit for
                end for
            end if
        end if
        if row.Count() > 0 or waiting
            rows.Push(row)
            keys.Push(key)
        end if
    end for
    return {rows: rows, keys: keys}
end function

function homeSlides(data as Dynamic) as Object
    slides = []
    if type(data) <> "roAssociativeArray" then return slides
    for i = 0 to 9
        for each key in ["movies", "series"]
            if type(data[key]) = "roArray"
                if i < data[key].Count()
                    entry = data[key][i]
                    if type(entry) = "roAssociativeArray"
                        if validItemId(entry.id) and artworkPath(entry) <> "pkg:/icon.png"
                            slides.Push(entry)
                        end if
                    end if
                end if
            end if
            if slides.Count() >= 6 then return slides
        end for
    end for
    if slides.Count() = 0 and data.state = "loading" and type(data.channels) = "roArray"
        if data.channels.Count() > 0 then slides.Push(data.channels[0])
    end if
    return slides
end function

sub renderHero()
    art = m.top.findNode("heroArt")
    fallback = m.top.findNode("heroFallback")
    art.SetHttpAgent(libraryHttp())
    item = invalid
    if m.homeSlides.Count() > 0 then item = m.homeSlides[m.homeSlide]
    m.top.findNode("heroArt").visible = item <> invalid
    fallback.visible = item <> invalid
    actions = CreateObject("roSGNode", "ContentNode")
    if item = invalid
        m.top.findNode("heroTag").text = "SEVEN TV"
        m.top.findNode("heroTitle").text = "Sua biblioteca"
        m.top.findNode("heroMeta").text = "Explore canais, filmes e séries."
        art.uri = ""
    else
        tag = "Filme em destaque"
        if item.kind = "series" then tag = "Série em destaque"
        if item.kind = "live" then tag = "Canal em destaque"
        m.top.findNode("heroTag").text = tag + "  ·  " + (m.homeSlide + 1).ToStr() + "/" + m.homeSlides.Count().ToStr()
        title = item.title
        if item.kind = "series" and item.seriesTitle <> invalid then title = item.seriesTitle
        m.top.findNode("heroTitle").text = title
        fallback.text = title
        meta = ""
        if item.category <> invalid then meta = item.category
        m.top.findNode("heroMeta").text = meta
        art.uri = artworkPath(item)
        watch = "Assistir agora"
        if isSeriesFolder(item) then watch = "Ver episódios"
        actions.CreateChild("ContentNode").title = watch
        if item.kind <> "live" then actions.CreateChild("ContentNode").title = "Mais informações"
        if m.homeSlides.Count() > 1 then actions.CreateChild("ContentNode").title = "Próximo destaque"
    end if
    m.heroActions.content = actions
end sub

sub heroArtStatus()
    m.top.findNode("heroFallback").visible = m.homeSlides.Count() > 0 and m.top.findNode("heroArt").loadStatus <> "ready"
end sub

sub changeHero(delta as Integer)
    if m.homeSlides.Count() < 2 then return
    m.homeSlide = (m.homeSlide + delta + m.homeSlides.Count()) mod m.homeSlides.Count()
    renderHero()
    m.heroActions.SetFocus(true)
end sub

sub heroItemSelected()
    if m.busy or m.homeSlides.Count() = 0 or not homeMode() then return
    index = m.heroActions.itemSelected
    item = m.homeSlides[m.homeSlide]
    m.homePreferHero = true
    if index = 0
        if isSeriesFolder(item)
            m.catalogItems = [item]
            selectLibraryTitle(0, false)
            chooseDetail(1)
        else
            playItem(item)
        end if
    else if index = 1 and item.kind <> "live"
        m.catalogItems = [item]
        selectLibraryTitle(0, false)
        openDetails()
    else
        changeHero(1)
    end if
end sub

function homeHasItems(rows as Object) as Boolean
    for each row in rows
        if row.Count() > 0 then return true
    end for
    return false
end function

sub showHomeSurface()
    showLibraryChrome()
    showLiveSurface()
    m.top.findNode("settingsPanel").visible = false
    m.top.findNode("homePanel").visible = true
    m.top.findNode("categoryPanel").visible = false
    m.top.findNode("categoryTitle").visible = false
    m.categories.visible = false
    m.top.findNode("catalogTitle").visible = false
    m.top.findNode("pageInfo").visible = false
    m.pagingActions.visible = false
    m.top.findNode("catalogStatus").translation = [245, 337]
    m.top.findNode("catalogStatus").width = 680
    m.channelList.visible = false
    m.grid.visible = false
    m.top.findNode("sectionHint").text = "Início"
end sub

sub clearHomeDetail()
    cancelDetails()
    m.selected = invalid
    m.selectedId = ""
    m.selectedIndex = 0
    m.top.findNode("detailTitle").text = ""
    m.top.findNode("detailArt").uri = "pkg:/icon.png"
    m.top.findNode("detailCategory").text = ""
    m.top.findNode("detailSynopsis").text = ""
    m.detailActions.content = CreateObject("roSGNode", "ContentNode")
end sub

sub prepareHome()
    if not m.top.findNode("homePanel").visible or m.homeList.content = invalid
        renderHome()
    else
        showHomeSurface()
    end if
    setNotice("Atualizando sua biblioteca...")
end sub

sub renderHome()
    showHomeSurface()
    prior = m.homeFocus
    priorId = ""
    priorKey = ""
    if prior[0] >= 0 and prior[0] < m.homeRows.Count()
        oldRow = m.homeRows[prior[0]]
        priorKey = m.homeRowKeys[prior[0]]
        if prior[1] >= 0 and prior[1] < oldRow.Count() then priorId = oldRow[prior[1]].id
    end if
    view = homeRows(m.home)
    m.homeRows = view.rows
    m.homeRowKeys = view.keys
    oldSlideId = ""
    if m.homeSlide < m.homeSlides.Count() then oldSlideId = m.homeSlides[m.homeSlide].id
    m.homeSlides = homeSlides(m.home)
    m.homeSlide = 0
    for i = 0 to m.homeSlides.Count() - 1
        if m.homeSlides[i].id = oldSlideId then m.homeSlide = i
    end for
    renderHero()
    labels = {continueWatching:"Continuar assistindo",channels:"Canais em destaque",movies:"Filmes em destaque",series:"Séries em destaque"}
    nodes = CreateObject("roSGNode", "ContentNode")
    waiting = m.home = invalid
    if m.home <> invalid then waiting = m.home.state = "loading"
    for i = 0 to m.homeRows.Count() - 1
        rowNode = nodes.CreateChild("ContentNode")
        rowNode.title = labels[m.homeRowKeys[i]]
        for each entry in m.homeRows[i]
            appendLibraryItem(rowNode, entry)
        end for
        if m.homeRows[i].Count() = 0 and waiting
            empty = rowNode.CreateChild("ContentNode")
            empty.title = "Carregando..."
            empty.HDPosterUrl = "pkg:/icon.png"
        end if
    end for
    row = 0
    col = 0
    for i = 0 to m.homeRowKeys.Count() - 1
        if m.homeRowKeys[i] = priorKey then row = i
    end for
    if row < m.homeRows.Count()
        if m.homeRows[row].Count() = 0 and homeHasItems(m.homeRows)
            for i = 0 to m.homeRows.Count() - 1
                if m.homeRows[i].Count() > 0
                    row = i
                    exit for
                end if
            end for
        end if
    end if
    if priorId <> "" and row < m.homeRows.Count()
        for i = 0 to m.homeRows[row].Count() - 1
            if m.homeRows[row][i].id = priorId then col = i
        end for
    end if
    m.renderingHome = true
    m.homeList.SetHttpAgent(libraryHttp())
    m.top.findNode("detailArt").SetHttpAgent(libraryHttp())
    m.homeList.content = nodes
    if nodes.GetChildCount() > 0 then m.homeList.jumpToRowItem = [row, col]
    m.renderingHome = false
    if homeHasItems(m.homeRows) then selectHomeItem([row, col], false) else clearHomeDetail()
    if waiting and homeHasItems(m.homeRows)
        setNotice("Atualizando sua biblioteca...")
    else if waiting
        setNotice("Carregando sua biblioteca...")
    else if not homeHasItems(m.homeRows)
        setNotice("Nenhum título disponível nesta conta.")
    else if not m.mediaAgent.confirmed
        setNotice("Capas: sessão não confirmada.")
    else
        setNotice("")
    end if
    focusCatalog()
end sub

sub selectHomeItem(position as Dynamic, activate as Boolean)
    if not homeMode() then return
    if type(position) <> "roArray" or position.Count() <> 2 then return
    row = position[0]
    col = position[1]
    if row < 0 or row >= m.homeRows.Count() then return
    m.homeFocus = [row, col]
    m.homeSection = m.homeRowKeys[row]
    m.catalogItems = m.homeRows[row]
    if col < 0 or col >= m.catalogItems.Count()
        clearHomeDetail()
        return
    end if
    selectLibraryTitle(col, activate)
end sub

sub homeItemFocused()
    if m.renderingHome or m.busy or not m.homeList.HasFocus() then return
    selectHomeItem(m.homeList.rowItemFocused, false)
end sub

sub homeItemSelected()
    if m.renderingHome or m.busy then return
    selectHomeItem(m.homeList.rowItemSelected, true)
end sub
