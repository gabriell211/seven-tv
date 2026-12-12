sub providerInit()
    m.collection = ""
    m.saveCollection = ""
    m.saveEnabled = false
    m.top.findNode("library").visible = false
    m.menu.visible = true
    m.heading.visible = true
    m.description.visible = true
    m.status.visible = true
    m.username = ""
    m.password = ""
    m.kind = "live"
    m.category = ""
    m.groups = []
    m.query = ""
    m.series = ""
    m.cursor = ""
    m.nextCursor = ""
    m.cursors = []
    m.stopPath = ""
    m.selectedId = ""
    m.refreshAfterStop = false
    m.top.findNode("subscriptionContact").visible = true
    m.heading.text = "Entrar na Seven TV"
    m.description.text = "Use o usuário e a senha da sua assinatura."
    m.status.text = ""
    providerLoginMenu()
end sub

sub providerAction(content as Object, title as String, action as String)
    node = content.CreateChild("ContentNode")
    node.title = title
    m.items.Push({action: action})
end sub

sub providerLoginMenu()
    content = CreateObject("roSGNode", "ContentNode")
    m.items = []
    providerAction(content, "Entrar com usuário e senha", "login")
    m.menu.content = content
    m.menu.SetFocus(true)
end sub

sub providerKeyboard(role as String)
    m.keyboardRole = role
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    dialog.title = "Usuário"
    dialog.buttons = ["Continuar", "Cancelar"]
    if role = "password"
        dialog.title = "Senha"
        dialog.textEditBox.secureMode = true
    else if role = "search"
        dialog.title = "Buscar título"
        dialog.text = m.query
    end if
    dialog.ObserveField("buttonSelected", "providerKeyboardDone")
    m.top.dialog = dialog
end sub

sub providerKeyboardDone()
    dialog = m.top.dialog
    if dialog = invalid then return
    accepted = dialog.buttonSelected = 0
    value = dialog.text
    dialog.UnobserveField("buttonSelected")
    dialog.text = ""
    dialog.close = true
    if not accepted
        m.password = ""
        return
    end if
    if m.keyboardRole = "username"
        m.username = value
        providerKeyboard("password")
    else if m.keyboardRole = "password"
        m.password = value
        m.status.text = "Verificando acesso..."
        startRequest("provider-login")
    else
        m.query = value
        m.cursor = ""
        m.cursors = []
        startRequest("provider-catalog")
    end if
end sub

sub providerResult(result as Object, operation as String)
    if operation = "provider-login"
        m.username = ""
        m.password = ""
        if result.status = 200 and result.token <> invalid and result.token <> ""
            m.token = result.token
            m.top.findNode("subscriptionContact").visible = false
            startRequest("provider-catalog")
        else
            m.status.text = "Não foi possível validar o acesso. Tente novamente."
            providerLoginMenu()
        end if
    else if operation = "provider-catalog"
        if result.status = 401
            m.token = ""
            providerInit()
            return
        end if
        if result.status <> 200 or result.data = invalid
            m.status.text = "Biblioteca indisponível. Tente novamente."
            m.top.findNode("catalogStatus").text = "Biblioteca indisponível. Tente novamente."
            return
        end if
        if result.data.state = "loading" and result.data.items.Count() = 0
            m.status.text = "Carregando canais, filmes e séries..."
            m.timer.control = "start"
            return
        end if
        providerCatalog(result.data)
    else if operation = "provider-info"
        if result.status = 200 and result.data <> invalid
            showTitleInfo(result.data)
        else
            m.top.findNode("detailSynopsis").text = "Informações indisponíveis."
        end if
    else if operation = "provider-save"
        if result.status = 200
            if m.saveCollection = "favorites" then m.selected.favorite = m.saveEnabled
            if m.saveCollection = "watchlist" then m.selected.listed = m.saveEnabled
            renderDetailActions()
        else
            m.top.findNode("catalogStatus").text = "Não foi possível salvar."
        end if
    else if operation = "provider-play"
        if result.status = 410 or result.status = 404
            startRequest("provider-catalog")
            return
        end if
        if result.status <> 200 or result.data = invalid
            m.status.text = "Não foi possível iniciar o conteúdo."
            m.top.findNode("catalogStatus").text = "Não foi possível iniciar o conteúdo."
            return
        end if
        route = result.data.url
        safe = CreateObject("roRegex", "^/api/provider/(items|streams)/[a-f0-9-]{36}/(media|index[.]m3u8)$", "")
        if not safe.IsMatch(route) then return
        content = CreateObject("roSGNode", "ContentNode")
        content.url = m.origin + route
        content.streamFormat = result.data.type
        content.title = result.data.title
        content.HttpCertificatesFile = "common:/certs/ca-bundle.crt"
        content.HttpCookies = ["dom=" + Mid(m.origin, 9) + ";path=/;name=__Host-seven_tv_provider;val=" + m.token + ";"]
        m.stopPath = ""
        if result.data.stop <> invalid then m.stopPath = result.data.stop
        m.video.content = content
        m.video.visible = true
        m.video.SetFocus(true)
        m.video.control = "play"
    else if operation = "provider-stop"
        if m.refreshAfterStop
            m.refreshAfterStop = false
            startRequest("provider-catalog")
        end if
    else if operation = "provider-logout"
        m.token = ""
        providerInit()
    end if
end sub

sub providerCatalog(data as Object)
    if data.groups <> invalid and type(data.groups) = "roArray" then m.groups = data.groups
    m.top.findNode("library").visible = true
    m.menu.visible = false
    m.heading.visible = false
    m.description.visible = false
    m.status.visible = false
    m.top.findNode("subscriptionContact").visible = false
    m.catalogItems = data.items
    m.nextCursor = ""
    if data.next <> invalid then m.nextCursor = data.next
    title = "Canais ao vivo"
    if m.kind = "movies" then title = "Filmes"
    if m.kind = "series" then title = "Séries"
    if m.series <> "" then title = m.series
    m.top.findNode("catalogTitle").text = title
    m.top.findNode("catalogStatus").text = m.catalogItems.Count().ToStr() + " títulos nesta página"
    if m.catalogItems.Count() = 0 then m.top.findNode("catalogStatus").text = "Nenhum título encontrado."
    m.top.findNode("pageInfo").text = "Página " + (m.cursors.Count()+1).ToStr() + "  ·  Opções no menu"
    groups = CreateObject("roSGNode", "ContentNode")
    m.categoryValues = [""]
    groups.CreateChild("ContentNode").title = "Todos"
    for each group in m.groups
        if group <> invalid and group <> ""
            node = groups.CreateChild("ContentNode")
            node.title = group
            if data.categoryCounts <> invalid and data.categoryCounts.groups <> invalid
                for each row in data.categoryCounts.groups
                    if row.category = group then node.title = group + " (" + row.count.ToStr() + ")"
                end for
            end if
            m.categoryValues.Push(group)
        end if
    end for
    m.categories.content = groups
    entries = CreateObject("roSGNode", "ContentNode")
    safe = CreateObject("roRegex", "^/api/provider/items/[a-f0-9-]{36}/art$", "")
    agent = CreateObject("roHttpAgent")
    agent.SetCertificatesFile("common:/certs/ca-bundle.crt")
    agent.EnableCookies()
    agent.AddCookies([{version: 0, domain: Mid(m.origin,9), path: "/", name: "__Host-seven_tv_provider", value: m.token, secure: true}])
    m.grid.SetHttpAgent(agent)
    m.top.findNode("detailArt").SetHttpAgent(agent)
    for each entry in m.catalogItems
        node = entries.CreateChild("ContentNode")
        node.title = entry.title
        node.shortDescriptionLine1 = entry.title
        if entry.artwork <> invalid and safe.IsMatch(entry.artwork) then node.HDPosterUrl = m.origin + entry.artwork
    end for
    m.channelList.visible = m.kind = "live"
    m.grid.visible = m.kind <> "live"
    m.channelList.content = entries
    m.grid.content = entries
    if m.catalogItems.Count() > 0
        selectLibraryTitle(0, false)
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

sub initLibrary()
    m.nav = m.top.findNode("nav")
    m.categories = m.top.findNode("categories")
    m.channelList = m.top.findNode("channelList")
    m.grid = m.top.findNode("posterGrid")
    m.detailActions = m.top.findNode("detailActions")
    m.catalogItems = []
    m.categoryValues = []
    m.selected = invalid
    m.navActions = ["kind:live","kind:movies","kind:series","search","favorites","watchlist","previous","next","series-back","logout"]
    labels = ["Canais ao vivo","Filmes","Séries","Buscar","Favoritos","Minha Lista","Anterior","Próxima","Voltar às séries","Sair"]
    nav = CreateObject("roSGNode","ContentNode")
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

sub focusCatalog()
    if m.catalogItems.Count() = 0
        m.categories.SetFocus(true)
    else if m.kind = "live"
        m.channelList.SetFocus(true)
    else
        m.grid.SetFocus(true)
    end if
end sub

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
    m.selected = m.catalogItems[index]
    m.selectedId = m.selected.id
    m.top.findNode("detailTitle").text = m.selected.title
    category = ""
    if m.selected.category <> invalid then category = m.selected.category
    m.top.findNode("detailCategory").text = category
    m.top.findNode("detailSynopsis").text = ""
    art = ""
    safe = CreateObject("roRegex", "^/api/provider/items/[a-f0-9-]{36}/art$", "")
    if m.selected.artwork <> invalid and safe.IsMatch(m.selected.artwork) then art = m.origin + m.selected.artwork
    m.top.findNode("detailArt").uri = art
    renderDetailActions()
    if activate
        if m.kind = "live"
            startRequest("provider-play")
        else
            m.detailActions.SetFocus(true)
            startRequest("provider-info")
        end if
    end if
end sub

sub showTitleInfo(data as Object)
    if m.selected = invalid then return
    m.selected.favorite = data.favorite
    m.selected.listed = data.listed
    if data.synopsis <> invalid then m.top.findNode("detailSynopsis").text = data.synopsis
    renderDetailActions()
end sub

sub renderDetailActions()
    if m.selected = invalid then return
    actions = CreateObject("roSGNode","ContentNode")
    label = "Assistir agora"
    if m.series = "" and m.selected.seriesTitle <> invalid then label = "Ver episódios"
    actions.CreateChild("ContentNode").title = label
    favorite = "Favoritar"
    if m.selected.favorite = true then favorite = "Remover favorito"
    actions.CreateChild("ContentNode").title = favorite
    listed = "Minha Lista"
    if m.selected.listed = true then listed = "Remover da lista"
    actions.CreateChild("ContentNode").title = listed
    m.detailActions.content = actions
end sub

sub detailSelected()
    if m.busy or m.selected = invalid then return
    index = m.detailActions.itemSelected
    m.selectedId = m.selected.id
    if index = 0
        if m.series = "" and m.selected.seriesTitle <> invalid
            m.series = m.selected.seriesTitle
            m.cursor = ""
            m.cursors = []
            startRequest("provider-catalog")
        else
            startRequest("provider-play")
        end if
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

sub libraryNavSelect()
    if m.busy then return
    index = m.nav.itemSelected
    if index < 0 or index >= m.navActions.Count() then return
    action = m.navActions[index]
    if action = "search"
        providerKeyboard("search")
        return
    else if action = "logout"
        startRequest("provider-logout")
        return
    else if action = "next"
        if m.nextCursor = "" then return
        m.cursors.Push(m.cursor)
        m.cursor = m.nextCursor
    else if action = "previous"
        if m.cursors.Count() = 0 then return
        m.cursor = m.cursors.Pop()
    else if action = "series-back"
        m.series = ""
        m.cursor = ""
        m.cursors = []
    else
        if Left(action,5) = "kind:"
            m.kind = Mid(action,6)
            m.collection = ""
        else
            m.collection = action
        end if
        m.category = ""
        m.series = ""
        m.query = ""
        m.cursor = ""
        m.cursors = []
    end if
    startRequest("provider-catalog")
end sub

sub libraryCategorySelect()
    if m.busy then return
    index = m.categories.itemSelected
    if index < 0 or index >= m.categoryValues.Count() then return
    m.category = m.categoryValues[index]
    m.series = ""
    m.cursor = ""
    m.cursors = []
    startRequest("provider-catalog")
end sub

function libraryKey(key as String) as Boolean
    if m.busy then return true
    if key = "left"
        if m.detailActions.HasFocus()
            focusCatalog()
        else if m.channelList.HasFocus() or (m.grid.HasFocus() and m.grid.itemFocused mod 4 = 0)
            m.categories.SetFocus(true)
        else if m.categories.HasFocus()
            m.nav.SetFocus(true)
        else
            return false
        end if
        return true
    else if key = "right"
        if m.nav.HasFocus()
            m.categories.SetFocus(true)
        else if m.categories.HasFocus()
            focusCatalog()
        else if m.channelList.HasFocus() or (m.grid.HasFocus() and (m.grid.itemFocused mod 4 = 3 or m.grid.itemFocused = m.catalogItems.Count()-1))
            if m.selected <> invalid
                m.detailActions.SetFocus(true)
                if not m.busy then startRequest("provider-info")
            end if
        else
            return false
        end if
        return true
    else if key = "back" and not m.busy
        if m.series <> ""
            m.series = ""
            m.cursor = ""
            m.cursors = []
            startRequest("provider-catalog")
        else
            m.nav.SetFocus(true)
        end if
        return true
    end if
    return false
end function

sub providerCategoryMenu()
    content = CreateObject("roSGNode", "ContentNode")
    m.items = []
    providerAction(content, "Todas as categorias", "category:")
    for each group in m.groups
        if group <> invalid and group <> "" then providerAction(content, group, "category:" + group)
    end for
    providerAction(content, "Voltar", "category-back")
    m.menu.content = content
    m.menu.SetFocus(true)
    m.status.text = "Escolha uma categoria."
end sub

sub providerSelect()
    index = m.menu.itemSelected
    if index < 0 or index >= m.items.Count() then return
    entry = m.items[index]
    if entry.action <> invalid
        action = entry.action
        if action = "login"
            providerKeyboard("username")
            return
        else if action = "search"
            providerKeyboard("search")
            return
        else if action = "categories"
            providerCategoryMenu()
            return
        else if action = "category-back"
            startRequest("provider-catalog")
            return
        else if Left(action, 9) = "category:"
            m.category = Mid(action, 10)
            m.series = ""
            m.cursor = ""
            m.cursors = []
        else if action = "logout"
            startRequest("provider-logout")
            return
        else if Left(action, 5) = "kind:"
            m.kind = Mid(action, 6)
            m.category = ""
            m.series = ""
            m.query = ""
            m.cursor = ""
            m.cursors = []
        else if action = "next"
            m.cursors.Push(m.cursor)
            m.cursor = m.nextCursor
        else if action = "previous"
            m.cursor = m.cursors.Pop()
        else if action = "series-back"
            m.series = ""
            m.cursor = ""
            m.cursors = []
        end if
        startRequest("provider-catalog")
        return
    end if
    if m.series = "" and entry.seriesTitle <> invalid
        m.series = entry.seriesTitle
        m.cursor = ""
        m.cursors = []
        startRequest("provider-catalog")
        return
    end if
    m.selectedId = entry.id
    m.status.text = "Preparando reprodução..."
    startRequest("provider-play")
end sub
