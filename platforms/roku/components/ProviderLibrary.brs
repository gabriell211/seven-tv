sub initLibrary()
    m.nav = m.top.findNode("nav")
    m.categories = m.top.findNode("categories")
    m.catalogFilter = m.top.findNode("catalogFilter")
    m.filterOpen = false
    m.filterIndex = 0
    m.channelList = m.top.findNode("channelList")
    m.grid = m.top.findNode("posterGrid")
    m.detailActions = m.top.findNode("detailActions")
    m.headerSearch = m.top.findNode("headerSearch")
    m.pagingActions = m.top.findNode("pagingActions")
    m.settingsActions = m.top.findNode("settingsActions")
    initLive()
    m.settingsOpen = false
    m.liveGrid = false
    m.autoNext = true
    m.vodList = false
    preferences = CreateObject("roRegistrySection", "SevenTVPreferences")
    if preferences <> invalid
        m.liveGrid = preferences.Read("liveMode") = "grid"
        m.autoNext = preferences.Read("autoNext") <> "off"
        m.vodList = preferences.Read("vodMode") = "list"
    end if
    initHome()
    m.catalogItems = []
    m.categoryValues = []
    m.selected = invalid
    m.navActions = ["home","live","movies","series","kids","sports","favorites","watchlist","settings"]
    labels = ["Início","Canais ao vivo","Filmes","Séries","Infantil","Esportes","Favoritos","Minha lista","Configurações"]
    nav = CreateObject("roSGNode", "ContentNode")
    for each label in labels
        nav.CreateChild("ContentNode").title = label
    end for
    m.nav.content = nav
    m.currentNav = 0
    m.nav.ObserveField("itemFocused", "syncNavigation")
    m.top.findNode("library").ObserveField("focusedChild", "syncNavigation")
    m.top.ObserveField("focusedChild", "syncNavigation")
    m.headerSearch.ObserveField("visible", "syncNavigation")
    search = CreateObject("roSGNode", "ContentNode")
    search.CreateChild("ContentNode").title = "Buscar"
    m.headerSearch.content = search
    m.headerSearch.ObserveField("itemSelected", "headerSearchSelected")
    m.pagingActions.ObserveField("itemSelected", "pagingSelected")
    m.settingsActions.ObserveField("itemSelected", "settingsSelected")
    m.nav.ObserveField("itemSelected","libraryNavSelect")
    m.categories.ObserveField("itemSelected","libraryCategorySelect")
    m.catalogFilter.ObserveField("itemSelected","showCatalogFilter")
    m.channelList.ObserveField("itemFocused","channelFocused")
    m.grid.ObserveField("itemFocused","posterFocused")
    m.channelList.ObserveField("itemSelected","channelSelected")
    m.grid.ObserveField("itemSelected","posterSelected")
    m.detailActions.ObserveField("itemSelected","detailSelected")
end sub

sub syncNavigation()
    if not m.top.findNode("library").visible
        m.top.findNode("searchIcon").visible = false
        return
    end if
    expanded = m.nav.HasFocus() or not m.top.findNode("homePanel").visible
    m.top.findNode("navBackdrop").visible = expanded
    home = m.top.findNode("homePanel")
    if home.visible
        home.opacity = 1
        if expanded then home.opacity = 0.16
        m.top.findNode("catalogStatus").opacity = home.opacity
    else
        m.top.findNode("catalogStatus").opacity = 1
    end if
    m.nav.opacity = 0
    if expanded then m.nav.opacity = 1
    index = m.currentNav
    if m.nav.HasFocus() and m.nav.itemFocused >= 0 then index = m.nav.itemFocused
    m.top.findNode("navMark").translation = [25, 127 + 54 * index]
    for i = 0 to 8
        icon = m.top.findNode("navIcon" + i.ToStr())
        icon.blendColor = "0xC5BFD3FF"
        if i = index then icon.blendColor = "0xC298FFFF"
    end for
    m.top.findNode("searchIcon").visible = m.headerSearch.visible
    if m.top.findNode("homePanel").visible then paintHeroActions()
end sub

sub resetPaging()
    m.cursor = ""
    m.nextCursor = ""
    m.cursors = []
    m.selectedIndex = 0
end sub

sub resetBrowse()
    m.filterOpen = false
    resetPaging()
    m.kind = ""
    m.query = ""
    m.category = ""
    m.collection = ""
    m.series = ""
    m.season = ""
    m.folderId = ""
    m.parentPage = invalid
    m.playFirst = false
    m.showHome = false
end sub

sub openHome()
    m.currentNav = 0
    m.nav.jumpToItem = 0
    resetBrowse()
    m.showHome = true
    m.homeSection = ""
    m.homePreferHero = true
    m.heroButton = 0
    m.settingsOpen = false
    showLiveSurface()
    prepareHome()
    loadPage()
end sub

sub loadPage()
    m.retry = ""
    m.timer.control = "stop"
    if m.folderId <> ""
        startRequest("provider-episodes")
    else if m.showHome
        if not m.top.findNode("homePanel").visible then prepareHome()
        if m.progressTask <> invalid
            m.refreshProgressHome = true
            return
        end if
        startRequest("provider-home")
    else
        startRequest("provider-catalog")
    end if
end sub

sub setNotice(message as String)
    if m.top.findNode("library").visible
        m.top.findNode("catalogStatus").text = message
    else
        m.status.text = message
    end if
end sub

' Keep the on-screen catalog usable if the next category or page fails.
sub rememberCatalog()
    history = []
    history.Append(m.cursors)
    m.displayedCatalog = {
        index: 0, nav: m.currentNav, home: m.showHome, kind: m.kind, query: m.query, category: m.category
        collection: m.collection, series: m.series, season: m.season, folder: m.folderId
        parent: m.parentPage, cursors: history, cursor: m.cursor, nextCursor: m.nextCursor
    }
end sub

sub recoverCatalog()
    page = m.displayedCatalog
    resetBrowse()
    if page = invalid
        m.currentNav = 0
        m.nav.jumpToItem = 0
        m.showHome = true
        renderHome()
    else
        m.currentNav = page.nav
        m.nav.jumpToItem = page.nav
        m.showHome = page.home
        m.kind = page.kind
        m.query = page.query
        m.category = page.category
        m.collection = page.collection
        m.series = page.series
        m.season = page.season
        m.folderId = page.folder
        m.parentPage = page.parent
        m.cursors.Append(page.cursors)
        m.cursor = page.cursor
        m.nextCursor = page.nextCursor
        m.categories.jumpToItem = m.filterIndex
        m.selectedIndex = page.index
        if m.catalogItems.Count() > 0 then selectLibraryTitle(m.selectedIndex, false)
        showLiveSurface()
        layoutCatalog()
        focusCatalog()
    end if
    setNotice("Não foi possível abrir esta seção. Tente novamente.")
end sub

sub pageResult(operation as String, result as Object)
    data = result.data
    if result.status = 200 then hideErrorArt()
    if result.status <> 200 or type(data) <> "roAssociativeArray"
        if operation = "provider-state"
            retryLater(operation)
            return
        end if
        m.playFirst = false
        if result.status <= 0 then showErrorArt("network", operation)
        if result.status = 422 and m.cursor <> ""
            resetPaging()
            loadPage()
            return
        end if
        if operation = "provider-home" and homeMode()
            showHomeSurface()
            setNotice("Não foi possível atualizar. Tentando novamente...")
            retryLater(operation)
        else if m.top.findNode("library").visible and (operation = "provider-catalog" or m.top.findNode("homePanel").visible)
            recoverCatalog()
        else if not m.top.findNode("library").visible
            showRecovery("Sem conexão com a biblioteca. Vamos tentar de novo.")
            retryLater(operation)
        else
            setNotice("Não foi possível abrir. Tente novamente.")
            if m.folderId <> "" and m.parentPage <> invalid then returnToSeries()
        end if
        return
    end if
    if operation = "provider-state"
        if data.state = "loading" and data.total = m.importTotal
            retryLater(operation)
        else
            loadPage()
        end if
        return
    end if
    if data.state = "error" and data.total = 0
        if operation = "provider-home" and homeMode() and m.token <> ""
            showHomeSurface()
            setNotice("Não foi possível importar a biblioteca. Tente sair e entrar novamente.")
        else
            showRecovery("Entre novamente para atualizar sua biblioteca.")
        end if
        return
    end if
    if data.state = "loading"
        m.importTotal = data.total
        retryLater("provider-state")
        if data.total = 0
            if operation = "provider-home"
                showHomeSurface()
                setNotice("Importando sua biblioteca...")
            end if
            return
        end if
    end if
    if operation = "provider-home"
        if not homeMode() then return
        for each key in homeKeys()
            if type(data[key]) <> "roArray"
                setNotice("Resposta da biblioteca indisponível. Tentando novamente...")
                retryLater(operation)
                return
            end if
        end for
        m.home = data
        m.homeReady = true
        renderHome()
    else if type(data.items) = "roArray"
        validItems = []
        for each entry in data.items
            if validLibraryEntry(entry) then validItems.Push(entry)
        end for
        data.items = validItems
        if operation = "provider-episodes" and m.playFirst
            if data.items.Count() = 0 and not m.firstAvailable and not m.cancelPlay
                m.firstAvailable = true
                startRequest("provider-episodes")
                return
            end if
            m.playFirst = false
            if m.cancelPlay then return
            if data.items.Count() > 0
                playItem(data.items[0])
            else
                setNotice("Nenhum episódio disponível.")
            end if
            return
        end if
        providerCatalog(data)
    else if operation = "provider-catalog" and m.top.findNode("library").visible
        recoverCatalog()
    else
        setNotice("Biblioteca temporariamente indisponível.")
    end if
end sub

function pageTitle() as String
    if m.folderId <> "" then return m.series
    if m.showHome
        if m.homeSection = "continueWatching" then return "Continuar assistindo"
        if m.homeSection = "channels" then return "Canais em destaque"
        if m.homeSection = "movies" then return "Filmes em destaque"
        if m.homeSection = "series" then return "Séries em destaque"
        return "Início"
    end if
    if m.query <> "" then return "Busca por " + m.query
    if m.collection = "kids" then return "Infantil"
    if m.collection = "sports" then return "Esportes"
    if m.collection = "favorites" then return "Favoritos"
    if m.collection = "watchlist" then return "Minha lista"
    if m.kind = "movies" then return "Filmes"
    if m.kind = "series" then return "Séries"
    return "Canais ao vivo"
end function

sub addGroup(parent as Object, label as String, value as String)
    parent.CreateChild("ContentNode").title = label
    m.categoryValues.Push(value)
end sub

sub renderGroups(data as Object)
    nodes = CreateObject("roSGNode", "ContentNode")
    m.categoryValues = []
    groupTitle = "CATEGORIAS"
    active = m.category
    if m.folderId <> ""
        groupTitle = "TEMPORADAS"
        active = m.season
        addGroup(nodes,"Todas","")
        if type(data.seasons) = "roArray"
            for each row in data.seasons
                if type(row) = "roAssociativeArray"
                    if row.season = invalid
                        addGroup(nodes, "Outros", "unknown")
                    else if GetInterface(row.season, "ifInt") <> invalid
                        addGroup(nodes, "Temporada " + row.season.ToStr(), row.season.ToStr())
                    end if
                end if
            end for
        end if
    else
        if m.collection <> ""
            groupTitle = "TIPO"
            active = m.kind
            addGroup(nodes, "Todos", "")
            addGroup(nodes, "Canais", "live")
            addGroup(nodes, "Filmes", "movies")
            addGroup(nodes, "Séries", "series")
        else
            addGroup(nodes, "Todos", "")
            if type(data.groups) = "roArray"
                for each group in data.groups
                    if GetInterface(group, "ifString") <> invalid and group <> "" then addGroup(nodes, group, group)
                end for
            end if
        end if
    end if
    m.top.findNode("categoryTitle").text = groupTitle
    m.categories.content = nodes
    m.filterIndex = 0
    for i = 0 to m.categoryValues.Count()-1
        if m.categoryValues[i] = active then m.filterIndex = i
    end for
    m.categories.jumpToItem = m.filterIndex
    filterContent = CreateObject("roSGNode", "ContentNode")
    label = "Categorias"
    if m.collection <> "" then label = "Tipo"
    filterContent.CreateChild("ContentNode").title = label + "   ·   " + nodes.GetChild(m.filterIndex).title
    m.catalogFilter.content = filterContent
end sub

' Reuse the same selector for channels, seasons and the temporary filter.
sub layoutCatalog()
    syncNavigation()
    side = liveMode() or m.folderId <> ""
    panel = m.top.findNode("categoryPanel")
    label = m.top.findNode("categoryTitle")
    title = m.top.findNode("catalogTitle")
    status = m.top.findNode("catalogStatus")
    page = m.top.findNode("pageInfo")
    panel.visible = side or m.filterOpen
    label.visible = panel.visible
    m.categories.visible = panel.visible
    m.catalogFilter.visible = not side and m.categoryValues.Count() > 1
    m.grid.visible = not m.filterOpen and not m.catalogAsList
    m.channelList.visible = not m.filterOpen and m.catalogAsList
    m.pagingActions.visible = not m.filterOpen and m.pageActions.Count() > 0
    page.visible = not m.filterOpen
    title.visible = true
    title.translation = [250, 100]
    title.width = 960
    if m.catalogFilter.visible then title.width = 544
    status.translation = [251, 143]
    status.width = 958
    page.translation = [251, 640]
    page.width = 955
    if m.pagingActions.visible then page.width = 695
    m.pagingActions.translation = [979, 621]
    m.pagingActions.itemSize = [233, 30]
    m.channelList.translation = [252, 184]
    m.channelList.itemSize = [960, 44]
    m.channelList.numRows = 9
    if m.filterOpen
        panel.translation = [250, 183]
        panel.width = 966
        panel.height = 477
        label.translation = [274, 197]
        label.width = 900
        m.categories.translation = [272, 243]
        m.categories.itemSize = [920, 44]
        m.categories.numRows = 9
    else if side
        panel.translation = [235, 104]
        panel.width = 204
        panel.height = 556
        label.translation = [247, 113]
        label.width = 184
        m.categories.translation = [245, 158]
        m.categories.itemSize = [184, 41]
        m.categories.numRows = 12
        title.translation = [458, 103]
        title.width = 755
        status.translation = [458, 148]
        status.width = 755
        m.channelList.translation = [458, 191]
        m.channelList.itemSize = [755, 44]
        page.translation = [458, 615]
        page.width = 504
        if liveMode()
            title.width = 278
            status.width = 278
            m.channelList.translation = [458, 195]
            m.channelList.itemSize = [275, 42]
            m.channelList.numRows = 8
            page.translation = [458, 547]
            page.width = 278
            m.pagingActions.translation = [458, 580]
        end if
    end if
    hint = "OK  Detalhes     Play  Assistir"
    if m.catalogFilter.visible then hint = "Acima  Filtrar     OK  Detalhes     Play  Assistir"
    if liveMode() then hint = "OK  Assistir     Direita  Controles"
    if m.folderId <> "" then hint = "Temporadas     OK  Assistir     Direita  Detalhes"
    if m.filterOpen then hint = "OK  Aplicar     Voltar  Cancelar"
    m.top.findNode("sectionHint").text = hint
end sub

sub showCatalogFilter()
    if m.busy or m.expanded or m.filterOpen or not m.catalogFilter.visible then return
    m.filterOpen = true
    layoutCatalog()
    m.categories.jumpToItem = m.filterIndex
    m.categories.SetFocus(true)
end sub

sub closeCatalogFilter()
    if not m.filterOpen then return
    m.filterOpen = false
    layoutCatalog()
    focusCatalog()
end sub

sub showLibraryChrome()
    m.top.findNode("entryArt").visible = false
    m.menu.visible = false
    m.heading.visible = false
    m.description.visible = false
    m.status.visible = false
    m.top.findNode("subscriptionContact").visible = false
    m.top.findNode("library").visible = true
    m.headerSearch.visible = true
end sub

sub appendLibraryItem(entries as Object, entry as Object)
    node = entries.CreateChild("ContentNode")
    node.title = entry.title
    node.shortDescriptionLine1 = entry.title
    if m.folderId <> ""
        episode = episodeLabel(entry)
        if episode <> "" then node.title = episode + "   ·   " + entry.title
    end if
    node.live = entry.kind = "live"
    if homeMode() and entry.kind = "series" and GetInterface(entry.seriesTitle, "ifString") <> invalid and entry.seriesTitle <> "" then node.title = entry.seriesTitle
    node.HDPosterUrl = artworkPath(entry)
    node.shortDescriptionLine2 = ""
    if homeMode() then node.shortDescriptionLine2 = progressPercent(entry).ToStr()
end sub

sub providerCatalog(data as Object)
    showLibraryChrome()
    m.heroDelay.control = "stop"
    layoutDetails(false)
    m.top.findNode("homePanel").visible = false
    m.top.findNode("settingsPanel").visible = false
    m.settingsOpen = false
    m.filterOpen = false
    m.catalogItems = data.items
    m.nextCursor = ""
    if GetInterface(data.next, "ifString") <> invalid then m.nextCursor = data.next
    m.top.findNode("catalogTitle").text = pageTitle()
    count = m.catalogItems.Count()
    status = count.ToStr() + " títulos nesta página"
    if count = 1 then status = "1 título nesta página"
    if type(data.categoryCounts) = "roAssociativeArray" and m.category = "" and m.query = "" and m.folderId = ""
        if GetInterface(data.categoryCounts.total, "ifInt") <> invalid
            status = data.categoryCounts.total.ToStr() + " títulos"
            if data.categoryCounts.total = 1 then status = "1 título"
        end if
    end if
    if m.folderId <> ""
        status = count.ToStr() + " episódios nesta página"
        if count = 1 then status = "1 episódio nesta página"
    end if
    if count = 0 then status = "Nenhum título encontrado."
    if data.state = "loading" then status = "A biblioteca está sendo atualizada."
    setNotice(status)
    m.pageLabel = "Página " + (m.cursors.Count()+1).ToStr()
    m.top.findNode("pageInfo").text = m.pageLabel
    pages = CreateObject("roSGNode", "ContentNode")
    m.pageActions = []
    if m.cursors.Count() > 0
        pages.CreateChild("ContentNode").title = "Anterior"
        m.pageActions.Push("previous")
    end if
    if m.nextCursor <> ""
        pages.CreateChild("ContentNode").title = "Próxima"
        m.pageActions.Push("next")
    end if
    m.pagingActions.content = pages
    renderGroups(data)
    entries = CreateObject("roSGNode", "ContentNode")
    http = libraryHttp()
    if count > 0 and not m.mediaAgent.confirmed then setNotice("Capas indisponíveis.")
    m.grid.SetHttpAgent(http)
    m.top.findNode("detailArt").SetHttpAgent(http)
    for each entry in m.catalogItems
        appendLibraryItem(entries, entry)
    end for
    rememberCatalog()
    m.catalogAsList = m.folderId <> "" or (m.kind = "live" and not m.liveGrid) or (m.kind <> "live" and m.vodList)
    showLiveSurface()
    layoutCatalog()
    if m.catalogAsList
        m.channelList.content = entries
    else
        m.grid.posterDisplayMode = "scaleToZoom"
        if m.kind = "live" then m.grid.posterDisplayMode = "scaleToFit"
        m.grid.content = entries
    end if
    if count > 0
        if m.selectedIndex >= count then m.selectedIndex = count - 1
        if m.catalogAsList then m.channelList.jumpToItem = m.selectedIndex else m.grid.jumpToItem = m.selectedIndex
        selectLibraryTitle(m.selectedIndex, false)
    else
        m.selected = invalid
        m.top.findNode("detailTitle").text = ""
        m.top.findNode("detailArt").uri = ""
        m.top.findNode("detailCategory").text = ""
        m.top.findNode("detailSynopsis").text = ""
        m.detailActions.content = CreateObject("roSGNode", "ContentNode")
    end if
    focusCatalog()
end sub

sub focusCatalog()
    if m.settingsOpen
        m.settingsActions.SetFocus(true)
        return
    end if
    closeHomeDetails()
    if homeMode()
        if m.homePreferHero and m.homeSlides.Count() > 0
            renderHero()
            m.heroActions.SetFocus(true)
            paintHeroActions()
        else if homeHasItems(m.homeRows)
            m.homePreferHero = false
            selectHomeItem(m.homeFocus, false)
            m.homeList.jumpToRowItem = m.homeFocus
            m.homeList.SetFocus(true)
        else
            m.nav.SetFocus(true)
        end if
        return
    end if
    if m.filterOpen
        m.categories.SetFocus(true)
    else if m.catalogItems.Count() = 0
        if m.pagingActions.visible
            m.pagingActions.SetFocus(true)
        else if m.catalogFilter.visible
            m.catalogFilter.SetFocus(true)
        else if m.categories.visible
            m.categories.SetFocus(true)
        else
            m.nav.SetFocus(true)
        end if
    else if m.channelList.visible
        m.channelList.SetFocus(true)
    else
        m.grid.SetFocus(true)
    end if
end sub

sub libraryNavSelect()
    if m.busy then return
    chooseNavigation(m.nav.itemSelected)
end sub

function collectionKind(action as String) as String
    if action = "kids" then return "movies"
    if action = "sports" then return "live"
    return ""
end function

sub chooseNavigation(index as Integer)
    if index < 0 or index >= m.navActions.Count() then return
    cancelDetails()
    m.currentNav = index
    m.nav.jumpToItem = index
    action = m.navActions[index]
    if m.video.visible and m.liveInline and not m.busy
        clearLiveTransitions()
        m.pendingNavigation = index
        finishLiveTransition()
        return
    end if
    if action = "settings"
        showSettings()
        return
    end if
    m.settingsOpen = false
    m.top.findNode("settingsPanel").visible = false
    if action = "home"
        openHome()
        return
    else
        resetBrowse()
        if action = "live" or action = "movies" or action = "series"
            m.kind = action
        else
            m.collection = action
            m.kind = collectionKind(action)
        end if
    end if
    loadPage()
end sub

sub libraryCategorySelect()
    if m.busy then return
    chooseCategory(m.categories.itemSelected)
end sub

sub chooseCategory(index as Integer)
    if index < 0 or index >= m.categoryValues.Count() then return
    if m.filterOpen
        closeCatalogFilter()
        if index = m.filterIndex then return
    end if
    value = m.categoryValues[index]
    resetPaging()
    if m.folderId <> ""
        m.season = value
    else if m.collection <> ""
        m.kind = value
    else
        m.category = value
    end if
    loadPage()
end sub

function libraryHttp() as Object
    if m.mediaAgent = invalid then m.mediaAgent = mediaHttp()
    return m.mediaAgent.agent
end function

function mediaCookie(origin as String, token as String) as Dynamic
    if not validProviderSessionOrigin(origin) or not validProviderSessionToken(token) then return invalid
    ' The same host-bound, HTTPS-only session as the JSON API. Never put it in a URL or generic header.
    return {version: 0, domain: Mid(origin, 9), path: "/", name: "__Host-seven_tv_provider", value: token, secure: true}
end function

function mediaCookieMatches(cookies as Dynamic, expected as Object) as Boolean
    if type(cookies) <> "roArray" then return false
    for each cookie in cookies
        if type(cookie) = "roAssociativeArray"
            if cookie.domain = expected.domain and cookie.path = expected.path and cookie.name = expected.name and cookie.value = expected.value then return true
        end if
    end for
    return false
end function

function mediaHttp() as Object
    agent = CreateObject("roHttpAgent")
    agent.SetCertificatesFile("common:/certs/ca-bundle.crt")
    agent.EnableCookies()
    confirmed = false
    expected = mediaCookie(m.origin, m.token)
    if expected <> invalid
        try
            added = agent.AddCookies([expected])
            if added
                ' Roku OS 12+ supports an explicit HTTPS cookie query.
                try
                    cookies = agent.GetCookies(expected.domain, "/api/provider/", true)
                catch unsupported
                    cookies = agent.GetCookies(expected.domain, "/api/provider/")
                end try
                confirmed = mediaCookieMatches(cookies, expected)
            end if
        catch failure
            ' Older devices/simulators may reject the native cookie API. Do not log its exception or credentials.
            confirmed = false
        end try
    end if
    if not confirmed then print "Seven TV: sessão de mídia não confirmada pelo Roku"
    return {agent: agent, confirmed: confirmed}
end function

sub browseSearch(query as String)
    if m.video.visible and m.liveInline
        clearLiveTransitions()
        m.pendingSearch = query
        finishLiveTransition()
        return
    end if
    if m.busy
        ' An open keyboard can outlive a reconnect or stop request.
        m.pendingSearch = query
        m.pendingNavigation = invalid
        m.pendingLive = invalid
        m.pendingLiveReconnect = false
        m.localStopPending = true
        if m.operation = "provider-play" or m.operation = "provider-compat" then m.cancelPlay = true
        return
    end if
    if query = ""
        openHome()
    else
        resetBrowse()
        m.query = query
        loadPage()
    end if
end sub

sub headerSearchSelected()
    if m.busy or not m.top.findNode("library").visible then return
    providerKeyboard("search")
end sub

sub pagingSelected()
    if m.busy or not m.pagingActions.visible then return
    index = m.pagingActions.itemSelected
    if index < 0 or index >= m.pageActions.Count() then return
    movePage(m.pageActions[index])
end sub

sub movePage(action as String)
    if action = "next"
        if m.nextCursor = "" then return
        m.cursors.Push(m.cursor)
        m.cursor = m.nextCursor
    else if action = "previous"
        if m.cursors.Count() = 0 then return
        m.cursor = m.cursors.Pop()
    else
        return
    end if
    m.selectedIndex = 0
    loadPage()
end sub

sub renderSettings()
    entries = CreateObject("roSGNode", "ContentNode")
    live = "Lista"
    if m.liveGrid then live = "Grade"
    vod = "Grade"
    if m.vodList then vod = "Lista"
    entries.CreateChild("ContentNode").title = "Canais: " + live + "  ·  Alterar"
    entries.CreateChild("ContentNode").title = "Filmes e séries: " + vod + "  ·  Alterar"
    autoplay = "Ativada"
    if not m.autoNext then autoplay = "Desativada"
    entries.CreateChild("ContentNode").title = "Reprodução automática do próximo episódio: " + autoplay
    entries.CreateChild("ContentNode").title = "Sair da conta"
    entries.CreateChild("ContentNode").title = "Voltar ao início"
    m.settingsActions.content = entries
end sub

sub showSettings()
    showLibraryChrome()
    m.timer.control = "stop"
    m.retry = ""
    m.settingsOpen = true
    m.showHome = false
    m.top.findNode("homePanel").visible = false
    syncNavigation()
    showLiveSurface()
    m.top.findNode("settingsPanel").visible = true
    renderSettings()
    m.top.findNode("sectionHint").text = "Configurações"
    m.settingsActions.SetFocus(true)
end sub

sub settingsSelected()
    if not m.settingsOpen or m.busy then return
    chooseSetting(m.settingsActions.itemSelected)
end sub

sub chooseSetting(index as Integer)
    if index = 0 or index = 1 or index = 2
        section = CreateObject("roRegistrySection", "SevenTVPreferences")
        if index = 0
            m.liveGrid = not m.liveGrid
            if section <> invalid
                value = "list"
                if m.liveGrid then value = "grid"
                section.Write("liveMode", value)
                section.Flush()
            end if
        else if index = 2
            m.autoNext = not m.autoNext
            if section <> invalid
                value = "off"
                if m.autoNext then value = "on"
                section.Write("autoNext", value)
                section.Flush()
            end if
        else
            m.vodList = not m.vodList
            if section <> invalid
                value = "grid"
                if m.vodList then value = "list"
                section.Write("vodMode", value)
                section.Flush()
            end if
        end if
        renderSettings()
        m.settingsActions.jumpToItem = index
        m.settingsActions.SetFocus(true)
    else if index = 3
        startRequest("provider-logout")
    else if index = 4
        openHome()
    end if
end sub
