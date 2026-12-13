sub initLibrary()
    m.nav = m.top.findNode("nav")
    m.categories = m.top.findNode("categories")
    m.channelList = m.top.findNode("channelList")
    m.grid = m.top.findNode("posterGrid")
    m.detailActions = m.top.findNode("detailActions")
    m.catalogItems = []
    m.categoryValues = []
    m.selected = invalid
    m.navActions = ["home","live","movies","series","search","kids","sports","favorites","watchlist","previous","next","logout"]
    labels = ["Início","Canais ao vivo","Filmes","Séries","Buscar","Infantil","Esportes","Favoritos","Minha lista","Anterior","Próxima","Sair"]
    nav = CreateObject("roSGNode", "ContentNode")
    for each label in labels
        nav.CreateChild("ContentNode").title = label
    end for
    m.nav.content = nav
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
    loadPage()
end sub

sub loadPage()
    m.retry = ""
    m.timer.control = "stop"
    if m.folderId <> ""
        startRequest("provider-episodes")
    else if m.showHome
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
    if result.status <> 200 or data = invalid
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
        if not m.top.findNode("library").visible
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
        showRecovery("Entre novamente para atualizar sua biblioteca.")
        return
    end if
    if data.state = "loading"
        m.importTotal = data.total
        retryLater("provider-state")
        if data.total = 0 then return
    end if
    if operation = "provider-home"
        m.home = data
        renderHome()
    else if type(data.items) = "roArray"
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

sub renderHome()
    groups = []
    m.sections = []
    keys = ["continueWatching","channels","movies","series"]
    labels = ["Continuar","Ao vivo","Filmes","Séries"]
    choice = 0
    for i = 0 to keys.Count()-1
        rows = m.home[keys[i]]
        if type(rows) = "roArray" and rows.Count() > 0
            if m.homeSection = keys[i] then choice = groups.Count()
            m.sections.Push(keys[i])
            groups.Push(labels[i])
        end if
    end for
    items = []
    if groups.Count() > 0
        m.homeSection = m.sections[choice]
        items = m.home[m.homeSection]
    end if
    providerCatalog({items: items, groups: groups, state: m.home.state})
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
    else if m.showHome
        groupTitle = "DESTAQUES"
        active = m.homeSection
        for i = 0 to m.sections.Count()-1
            addGroup(nodes, data.groups[i], m.sections[i])
        end for
    else
        if m.collection <> ""
            groupTitle = "TIPO"
            active = m.kind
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

sub providerCatalog(data as Object)
    m.menu.visible = false
    m.heading.visible = false
    m.description.visible = false
    m.status.visible = false
    m.top.findNode("subscriptionContact").visible = false
    m.top.findNode("library").visible = true
    m.catalogItems = data.items
    m.nextCursor = ""
    if data.next <> invalid then m.nextCursor = data.next
    m.top.findNode("catalogTitle").text = pageTitle()
    hint = "OK para escolher"
    if m.folderId <> "" then hint = "Voltar para a série"
    if m.showHome then hint = "Início"
    m.top.findNode("sectionHint").text = hint
    count = m.catalogItems.Count()
    status = count.ToStr() + " nesta seleção"
    if data.categoryCounts <> invalid and m.category = "" and m.query = "" then status = data.categoryCounts.total.ToStr() + " títulos"
    if count = 0 then status = "Nenhum título encontrado."
    if data.state = "loading" then status = "A biblioteca está sendo atualizada."
    setNotice(status)
    page = "Página " + (m.cursors.Count()+1).ToStr()
    if m.nextCursor <> "" then page = page + "   ·   Próxima no menu"
    if m.showHome then page = "Use as setas para explorar"
    m.top.findNode("pageInfo").text = page
    renderGroups(data)
    entries = CreateObject("roSGNode", "ContentNode")
    http = mediaHttp()
    m.grid.SetHttpAgent(http)
    m.top.findNode("detailArt").SetHttpAgent(http)
    for each entry in m.catalogItems
        node = entries.CreateChild("ContentNode")
        node.title = entry.title
        node.shortDescriptionLine1 = entry.title
        node.HDPosterUrl = artworkPath(entry)
    end for
    asList = m.folderId <> "" or m.kind = "live" or (m.showHome and m.homeSection = "channels")
    m.channelList.visible = asList
    m.grid.visible = not asList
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
    if m.catalogItems.Count() = 0
        if m.categoryValues.Count() > 0 then m.categories.SetFocus(true) else m.nav.SetFocus(true)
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

sub chooseNavigation(index as Integer)
    if index < 0 or index >= m.navActions.Count() then return
    action = m.navActions[index]
    if action = "search"
        providerKeyboard("search")
        return
    else if action = "logout"
        startRequest("provider-logout")
        return
    else if action = "home"
        openHome()
        return
    else if action = "next"
        if m.nextCursor = "" then return
        m.cursors.Push(m.cursor)
        m.cursor = m.nextCursor
        m.selectedIndex = 0
    else if action = "previous"
        if m.cursors.Count() = 0 then return
        m.cursor = m.cursors.Pop()
        m.selectedIndex = 0
    else
        previousKind = m.kind
        resetBrowse()
        if action = "live" or action = "movies" or action = "series"
            m.kind = action
        else
            m.collection = action
            m.kind = previousKind
            if m.kind = "" then m.kind = "movies"
            if action = "sports" then m.kind = "live"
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
    else if m.showHome
        m.homeSection = value
        renderHome()
        return
    else if m.collection <> ""
        m.kind = value
    else
        m.category = value
    end if
    loadPage()
end sub

function mediaHttp() as Object
    http = CreateObject("roHttpAgent")
    http.SetCertificatesFile("common:/certs/ca-bundle.crt")
    http.EnableCookies()
    http.AddCookies([{version: 0, domain: Mid(m.origin,9), path: "/", name: "__Host-seven_tv_provider", value: m.token, secure: true}])
    return http
end function
