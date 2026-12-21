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
    m.heroButton = 0
    m.heroDelay = m.top.findNode("heroDelay")
    m.heroDelay.ObserveField("fire", "loadHeroArt")
    m.heroUri = ""
    m.expanded = false
    m.heroDots = m.top.findNode("heroDots")
    for i = 0 to 5
        dot = m.heroDots.CreateChild("Rectangle")
        dot.height = 5
        dot.width = 24
        dot.translation = [30 * i, 0]
    end for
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
    for each key in homeKeys()
        row = []
        if type(data) = "roAssociativeArray"
            if type(data[key]) = "roArray"
                for each entry in data[key]
                    if validLibraryEntry(entry) then row.Push(entry)
                    if row.Count() >= 12 then exit for
                end for
            end if
        end if
        if row.Count() > 0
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
            if type(data[key]) = "roArray" and i < data[key].Count()
                entry = data[key][i]
                if validLibraryEntry(entry) and artworkPath(entry) <> "pkg:/icon.png" then slides.Push(entry)
            end if
            if slides.Count() >= 6 then return slides
        end for
    end for
    ' A missing poster must not make the primary action inaccessible.
    if slides.Count() = 0
        seen = {}
        for each key in homeKeys()
            if type(data[key]) = "roArray"
                for each entry in data[key]
                    if validLibraryEntry(entry) and seen[entry.id] <> true
                        slides.Push(entry)
                        seen[entry.id] = true
                    end if
                    if slides.Count() = 6 then return slides
                end for
            end if
        end for
    end if
    return slides
end function

sub renderHero()
    item = invalid
    if m.homeSlides.Count() > 0 then item = m.homeSlides[m.homeSlide]
    if not m.homePreferHero and m.selected <> invalid then item = m.selected
    previewHero(item, m.homePreferHero)
end sub

sub previewHero(item as Dynamic, featured as Boolean)
    art = m.top.findNode("heroArt")
    m.heroDelay.control = "stop"
    m.heroActions.visible = featured and item <> invalid
    m.heroDots.visible = featured and m.homeSlides.Count() > 1
    m.top.findNode("rowHint").visible = not featured and item <> invalid
    if item = invalid
        m.top.findNode("heroTag").text = "SEVEN TV"
        m.top.findNode("heroTitle").text = "Sua biblioteca"
        m.top.findNode("heroMeta").text = "Explore canais, filmes e séries."
        m.heroUri = ""
        loadHeroArt()
        return
    end if
    tag = "FILME"
    if item.kind = "series" then tag = "SÉRIE"
    if item.kind = "live" then tag = "CANAL"
    if featured
        tag = tag + " EM DESTAQUE"
    else
        tag = tag + "   /   " + (m.homeFocus[1] + 1).ToStr() + " de " + m.catalogItems.Count().ToStr()
    end if
    title = item.title
    if item.kind = "series" and GetInterface(item.seriesTitle, "ifString") <> invalid and item.seriesTitle <> "" then title = item.seriesTitle
    m.top.findNode("heroTag").text = tag
    m.top.findNode("heroTitle").text = title
    m.top.findNode("heroMeta").text = itemMeta(item)
    m.top.findNode("watchLabel").text = watchLabel(item)
    m.top.findNode("rowHint").text = "OK  Detalhes      Play  " + watchLabel(item)
    for i = 0 to 5
        dot = m.heroDots.GetChild(i)
        dot.visible = i < m.homeSlides.Count()
        dot.color = "0xFFFFFF70"
        if i = m.homeSlide then dot.color = "0xFFFFFFFF"
    end for
    paintHeroActions()
    m.heroUri = artworkPath(item)
    if m.heroUri = "pkg:/icon.png" then m.heroUri = ""
    art.loadDisplayMode = "scaleToZoom"
    if item.kind = "live" then art.loadDisplayMode = "scaleToFit"
    if featured or m.heroUri = "" or art.uri = m.heroUri
        loadHeroArt()
    else
        ' Only request the final poster during a long press on the remote.
        art.visible = false
        m.top.findNode("heroFallback").visible = true
        m.heroDelay.control = "start"
    end if
end sub

sub loadHeroArt()
    art = m.top.findNode("heroArt")
    if art.uri <> m.heroUri then art.uri = m.heroUri
    heroArtStatus()
end sub

sub heroArtStatus()
    art = m.top.findNode("heroArt")
    ready = art.uri <> "" and art.uri = m.heroUri and art.loadStatus = "ready"
    if ready and not art.visible
        m.top.findNode("heroFade").control = "stop"
        m.top.findNode("heroFade").control = "start"
    end if
    art.visible = ready
    m.top.findNode("heroFallback").visible = not ready
end sub

sub paintHeroActions()
    if m.homeSlides.Count() < 2 and m.heroButton > 1 then m.heroButton = 0
    buttons = ["watch", "info", "next"]
    for i = 0 to 2
        fill = m.top.findNode(buttons[i] + "Fill")
        icon = m.top.findNode(buttons[i] + "Icon")
        fill.visible = i < 2 or m.homeSlides.Count() > 1
        icon.visible = fill.visible
        fill.blendColor = "0x393347F5"
        icon.blendColor = "0xFFFFFFFF"
        if i = 0 then fill.blendColor = "0x7032C5FF"
        if m.heroActions.HasFocus() and i = m.heroButton
            fill.blendColor = "0xFFFFFFFF"
            icon.blendColor = "0x151020FF"
        end if
        if i < 2 then m.top.findNode(buttons[i] + "Label").color = icon.blendColor
    end for
end sub

sub changeHero(delta as Integer)
    if m.homeSlides.Count() < 2 then return
    m.homeSlide = (m.homeSlide + delta + m.homeSlides.Count()) mod m.homeSlides.Count()
    m.heroButton = 0
    renderHero()
end sub

sub heroItemSelected()
    if m.busy or m.homeSlides.Count() = 0 or not homeMode() then return
    item = m.homeSlides[m.homeSlide]
    if m.heroButton = 0
        watchTitle(item)
    else if m.heroButton = 1
        m.catalogItems = [item]
        selectLibraryTitle(0, false)
        openDetails()
    else
        changeHero(1)
    end if
end sub

function heroKey(key as String) as Boolean
    if LCase(key) = "ok"
        heroItemSelected()
    else if key = "play"
        watchTitle(m.homeSlides[m.homeSlide])
    else if key = "right"
        if m.heroButton < 1 or (m.heroButton = 1 and m.homeSlides.Count() > 1)
            m.heroButton = m.heroButton + 1
        else
            changeHero(1)
        end if
    else if key = "left" and m.heroButton > 0
        m.heroButton = m.heroButton - 1
    else if key = "left" or key = "back"
        m.nav.SetFocus(true)
    else if key = "up"
        m.headerSearch.SetFocus(true)
    else if key = "down"
        if homeHasItems(m.homeRows)
            m.homePreferHero = false
            focusCatalog()
        end if
    else if key = "rev"
        changeHero(-1)
    else if key = "fwd"
        changeHero(1)
    else
        return false
    end if
    paintHeroActions()
    return true
end function

function homeHasItems(rows as Object) as Boolean
    for each row in rows
        if row.Count() > 0 then return true
    end for
    return false
end function

sub showHomeSurface()
    m.displayedCatalog = invalid
    showLibraryChrome()
    showLiveSurface()
    m.top.findNode("settingsPanel").visible = false
    m.top.findNode("homePanel").visible = true
    m.top.findNode("categoryPanel").visible = false
    m.top.findNode("categoryTitle").visible = false
    m.categories.visible = false
    m.top.findNode("catalogTitle").visible = false
    m.top.findNode("catalogFilter").visible = false
    m.top.findNode("pageInfo").visible = false
    m.pagingActions.visible = false
    m.top.findNode("catalogStatus").translation = [117, 328]
    m.top.findNode("catalogStatus").width = 828
    m.top.findNode("detailPane").visible = false
    m.channelList.visible = false
    m.grid.visible = false
    m.top.findNode("sectionHint").text = ""
    syncNavigation()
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
        focusCatalog()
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
    m.top.findNode("heroArt").SetHttpAgent(libraryHttp())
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
    end for
    row = 0
    col = 0
    for i = 0 to m.homeRowKeys.Count() - 1
        if m.homeRowKeys[i] = priorKey then row = i
    end for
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
    m.homeFocus = [row, col]
    if not homeHasItems(m.homeRows)
        clearHomeDetail()
        renderHero()
    else if m.homePreferHero
        selectHomeItem(m.homeFocus, false)
    end if
    if waiting and homeHasItems(m.homeRows)
        setNotice("Atualizando sua biblioteca...")
    else if waiting
        setNotice("Carregando sua biblioteca...")
    else if not homeHasItems(m.homeRows)
        setNotice("Nenhum título disponível nesta conta.")
    else if not m.mediaAgent.confirmed
        setNotice("Não foi possível confirmar o acesso às capas.")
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
    selectLibraryTitle(col, false)
    if not m.homePreferHero then previewHero(m.selected, false)
    if activate then openDetails()
end sub

sub homeItemFocused()
    if m.renderingHome or m.busy or not m.homeList.HasFocus() then return
    selectHomeItem(m.homeList.rowItemFocused, false)
end sub

sub homeItemSelected()
    if m.renderingHome or m.busy or not m.homeList.HasFocus() then return
    selectHomeItem(m.homeList.rowItemSelected, true)
end sub
