sub initLibrary()
    m.nav = m.top.findNode("nav")
    m.categories = m.top.findNode("categories")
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
    search = CreateObject("roSGNode", "ContentNode")
    search.CreateChild("ContentNode").title = "Buscar"
    m.headerSearch.content = search
    m.headerSearch.ObserveField("itemSelected", "headerSearchSelected")
    m.pagingActions.ObserveField("itemSelected", "pagingSelected")
    m.settingsActions.ObserveField("itemSelected", "settingsSelected")
    m.nav.ObserveField("itemSelected","libraryNavSelect")
    m.categories.ObserveField("itemSelected","libraryCategorySelect")
    m.channelList.ObserveField("itemFocused","channelFocused")
    m.grid.ObserveField("itemFocused","posterFocused")
    m.channelList.ObserveField("itemSelected","channelSelected")
    m.grid.ObserveField("itemSelected","posterSelected")
    m.detailActions.ObserveField("itemSelected","detailSelected")
end sub

sub resetPaging()
    m.cursor = ""
    m.nextCursor = ""
    m.cursors = []
    m.selectedIndex = 0
end sub

sub resetBrowse()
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

sub pageResult(operation as String, result as Object)
    data = result.data
    if result.status <> 200 or type(data) <> "roAssociativeArray"
        if operation = "provider-state"
            retryLater(operation)
            return
        end if
        m.playFirst = false
        if result.status = 422 and m.cursor <> ""
            resetPaging()
            loadPage()
            return
        end if
        if operation = "provider-home" and homeMode()
            showHomeSurface()
            setNotice("Não foi possível atualizar. Tentando novamente...")
            retryLater(operation)
        else if m.top.findNode("homePanel").visible and m.top.findNode("library").visible
            ' A failed category request must not leave Home visible with category navigation state.
            resetBrowse()
            m.showHome = true
            selectHomeItem(m.homeFocus, false)
            focusCatalog()
            setNotice("Não foi possível abrir esta categoria. Tente novamente.")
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
                if row.season = invalid
                    addGroup(nodes, "Outros", "unknown")
                else
                    addGroup(nodes, "Temporada " + row.season.ToStr(), row.season.ToStr())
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
                    if group <> invalid and group <> "" then addGroup(nodes, group, group)
                end for
            end if
        end if
    end if
    m.top.findNode("categoryTitle").text = groupTitle
    m.categories.content = nodes
    for i = 0 to m.categoryValues.Count()-1
        if m.categoryValues[i] = active then m.categories.jumpToItem = i
    end for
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
    m.top.findNode("categoryPanel").visible = true
    m.top.findNode("categoryTitle").visible = true
    m.categories.visible = true
    m.top.findNode("catalogTitle").visible = true
    m.top.findNode("pageInfo").visible = true
    m.top.findNode("catalogStatus").translation = [458, 148]
    m.top.findNode("catalogStatus").width = 470
    m.catalogItems = data.items
    m.nextCursor = ""
    if data.next <> invalid then m.nextCursor = data.next
    m.top.findNode("catalogTitle").text = pageTitle()
    hint = "OK para escolher"
    if m.folderId <> "" then hint = "Voltar para a série"
    if homeMode() then hint = "Início"
    m.top.findNode("sectionHint").text = hint
    count = m.catalogItems.Count()
    status = count.ToStr() + " nesta seleção"
    if data.categoryCounts <> invalid and m.category = "" and m.query = "" then status = data.categoryCounts.total.ToStr() + " títulos"
    if count = 0 then status = "Nenhum título encontrado."
    if data.state = "loading" then status = "A biblioteca está sendo atualizada."
    setNotice(status)
    page = "Página " + (m.cursors.Count()+1).ToStr()
    if m.nextCursor <> "" then page = page + "   ·   Avançar para a próxima"
    m.top.findNode("pageInfo").text = page
    pages = CreateObject("roSGNode", "ContentNode")
    m.pageActions = []
    if m.cursors.Count() > 0
        pages.CreateChild("ContentNode").title = "‹  Anterior"
        m.pageActions.Push("previous")
    end if
    if m.nextCursor <> ""
        pages.CreateChild("ContentNode").title = "Próxima  ›"
        m.pageActions.Push("next")
    end if
    m.pagingActions.content = pages
    m.pagingActions.visible = m.pageActions.Count() > 0
    renderGroups(data)
    entries = CreateObject("roSGNode", "ContentNode")
    http = libraryHttp()
    if count > 0 and not m.mediaAgent.confirmed then setNotice("Capas: sessão não confirmada.")
    m.grid.SetHttpAgent(http)
    m.top.findNode("detailArt").SetHttpAgent(http)
    for each entry in m.catalogItems
        appendLibraryItem(entries, entry)
    end for
    asList = m.folderId <> "" or (m.kind = "live" and not m.liveGrid) or (m.kind <> "live" and m.vodList)
    m.channelList.visible = asList
    m.grid.visible = not asList
    showLiveSurface()
    if asList
        m.channelList.content = entries
    else
        m.grid.content = entries
    end if
    if count > 0
        if m.selectedIndex >= count then m.selectedIndex = count - 1
        if asList then m.channelList.jumpToItem = m.selectedIndex else m.grid.jumpToItem = m.selectedIndex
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
    if homeMode()
        closeHomeDetails()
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
    if m.catalogItems.Count() = 0
        if m.pagingActions.visible then m.pagingActions.SetFocus(true) else if m.categoryValues.Count() > 0 then m.categories.SetFocus(true) else m.nav.SetFocus(true)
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
