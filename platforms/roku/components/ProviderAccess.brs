sub providerInit()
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
            return
        end if
        if result.data.state = "loading" and result.data.items.Count() = 0
            m.status.text = "Carregando canais, filmes e séries..."
            m.timer.control = "start"
            return
        end if
        providerCatalog(result.data)
    else if operation = "provider-play"
        if result.status = 410 or result.status = 404
            startRequest("provider-catalog")
            return
        end if
        if result.status <> 200 or result.data = invalid
            m.status.text = "Não foi possível iniciar o conteúdo."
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
    m.heading.text = "Sua biblioteca"
    m.description.text = "Canais ao vivo, filmes e séries."
    content = CreateObject("roSGNode", "ContentNode")
    m.items = []
    providerAction(content, "Canais ao vivo", "kind:live")
    providerAction(content, "Filmes", "kind:movies")
    providerAction(content, "Séries", "kind:series")
    providerAction(content, "Buscar", "search")
    label = "Todas as categorias"
    if m.category <> "" then label = m.category
    providerAction(content, "Categoria: " + label, "categories")
    for each entry in data.items
        node = content.CreateChild("ContentNode")
        node.title = entry.title
        if entry.category <> invalid and entry.category <> "" then node.title = entry.title + "  |  " + entry.category
        m.items.Push(entry)
    end for
    m.nextCursor = ""
    if data.next <> invalid then m.nextCursor = data.next
    if m.nextCursor <> "" then providerAction(content, "Próxima página", "next")
    if m.cursors.Count() > 0 then providerAction(content, "Página anterior", "previous")
    if m.series <> "" then providerAction(content, "Voltar às séries", "series-back")
    providerAction(content, "Atualizar biblioteca", "refresh")
    providerAction(content, "Sair", "logout")
    m.menu.content = content
    m.menu.SetFocus(true)
    m.status.text = "Selecione um título."
    if data.items.Count() = 0 then m.status.text = "Nenhum título encontrado."
end sub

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
