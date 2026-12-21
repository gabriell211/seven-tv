sub providerInit(prompt = true as Boolean)
    stopLiveMonitoring()
    dismissPlaybackAlert()
    m.retryVideoTimer.control = "stop"
    m.retrySource = invalid
    m.videoSource = invalid
    m.top.findNode("catalogFilter").visible = false
    hideNextHint()
    m.upNextClock.control = "stop"
    cancelDetails()
    m.heroDelay.control = "stop"
    m.heroUri = ""
    m.heroButton = 0
    m.videoDeadline.control = "stop"
    m.progressTimer.control = "stop"
    if m.progressTask <> invalid then m.progressTask.UnobserveField("result")
    m.progressTask = invalid
    m.progressPoint = invalid
    m.progressWrites = []
    m.refreshProgressHome = false
    m.detailCommands = []
    m.expanded = false
    m.top.findNode("detailPane").visible = false
    m.top.findNode("homePanel").visible = false
    m.detailActions.content = invalid
    m.top.findNode("heroTitle").text = ""
    m.top.findNode("heroMeta").text = ""
    m.top.findNode("detailTitle").text = ""
    m.top.findNode("detailSynopsis").text = ""
    m.video.visible = false
    m.video.control = "stop"
    m.video.content = invalid
    layoutLiveVideo(false)
    m.livePanel.visible = false
    m.top.findNode("livePreview").visible = false
    m.pendingLive = invalid
    m.pendingNavigation = invalid
    m.pendingSearch = invalid
    m.localStopPending = false
    m.pendingLiveReconnect = false
    m.resumeLiveFullscreen = false
    m.liveReconnects = 0
    m.sessionExpired = false
    m.liveInline = false
    m.liveFullscreen = false
    m.activeLink = invalid
    m.timer.control = "stop"
    m.retry = ""
    m.token = ""
    m.sourceId = ""
    m.rokucode = ""
    m.season = ""
    m.folderId = ""
    m.attempt = ""
    m.parentPage = invalid
    m.home = invalid
    m.displayedCatalog = invalid
    m.homeRows = []
    m.homeRowKeys = []
    m.homeSlides = []
    m.homeSlide = 0
    m.homeFocus = [0, 0]
    m.homePreferHero = true
    m.homeReady = false
    m.mediaAgent = invalid
    m.videoAuthReady = false
    m.homeList.content = invalid
    m.homeList.SetHttpAgent(CreateObject("roHttpAgent"))
    m.top.findNode("heroArt").SetHttpAgent(CreateObject("roHttpAgent"))
    m.top.findNode("heroArt").uri = ""
    m.heroActions.visible = false
    m.showHome = true
    m.homeSection = ""
    m.catalogItems = []
    m.selected = invalid
    m.selectedIndex = 0
    m.cancelPlay = false
    m.playFirst = false
    m.importTotal = -1
    m.infoTask = invalid
    m.collection = ""
    m.saveCollection = ""
    m.saveEnabled = false
    m.top.findNode("entryArt").visible = true
    m.top.findNode("library").visible = false
    m.currentNav = 0
    m.nav.jumpToItem = 0
    m.headerSearch.visible = false
    m.settingsOpen = false
    m.top.findNode("settingsPanel").visible = false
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
    m.queuedStopPath = ""
    m.selectedId = ""
    showVideoLoader(false)
    m.playingItem = invalid
    m.nextEpisode = invalid
    m.fromStart = false
    m.channelList.content = invalid
    m.video.SetHttpAgent(CreateObject("roHttpAgent"))
    m.grid.SetHttpAgent(CreateObject("roHttpAgent"))
    m.top.findNode("detailArt").SetHttpAgent(CreateObject("roHttpAgent"))
    m.grid.content = invalid
    m.top.findNode("detailArt").uri = ""
    m.top.findNode("sectionHint").text = ""
    m.top.findNode("subscriptionContact").visible = prompt and not m.storeBuild
    m.heading.text = "Entrar no Seven TV"
    m.description.text = "Selecione a fonte da sua assinatura para continuar."
    if m.canLinkRoku = true then m.description.text = "No site, abra Configurações e escolha Conectar Roku. Ou entre pela sua fonte de assinatura."
    m.status.text = ""
    if prompt
        providerLoginMenu()
        loginShown()
    else
        m.menu.visible = false
        m.heading.text = "Seven TV"
        m.description.text = ""
    end if
end sub

sub providerAction(content as Object, title as String, action as String)
    node = content.CreateChild("ContentNode")
    node.title = title
    m.items.Push({action: action})
end sub

sub providerLoginMenu(preferCode = false as Boolean)
    content = CreateObject("roSGNode", "ContentNode")
    m.items = []
    index = 0
    for each source in m.sources
        if m.sourceId = source.id then index = m.items.Count()
        providerAction(content, source.label, source.id)
    end for
    if m.canLinkRoku = true
        if preferCode then index = m.items.Count()
        providerAction(content, "Entrar com código do site", "$link")
    end if
    m.menu.visible = true
    m.menu.content = content
    m.menu.jumpToItem = index
    m.menu.SetFocus(true)
end sub

sub providerKeyboard(role as String)
    m.keyboardRole = role
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    dialog.title = "Usuário"
    dialog.buttons = ["Continuar", "Cancelar"]
    if role = "link"
        dialog.title = "Digite os 10 números de Conectar Roku"
        dialog.buttons = ["Conectar", "Cancelar"]
        dialog.textEditBox.secureMode = true
    else if role = "password"
        dialog.title = "Senha"
        dialog.textEditBox.secureMode = true
    else if role = "search"
        dialog.title = "Buscar título"
        dialog.buttons = ["Buscar", "Cancelar"]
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
    m.top.dialog = invalid
    if not accepted
        m.username = ""
        m.password = ""
        return
    end if
    if m.keyboardRole = "link"
        submitRokuCode(value)
        return
    end if
    if m.keyboardRole <> "search" and value = ""
        m.username = ""
        m.password = ""
        m.status.text = "Informe os dados da assinatura."
        return
    end if
    if m.keyboardRole = "username"
        m.username = value
        providerKeyboard("password")
    else if m.keyboardRole = "password"
        m.password = value
        m.status.text = "Verificando sua assinatura..."
        startRequest("provider-login")
    else
        browseSearch(Left(value.Trim(), 100))
    end if
end sub

sub submitRokuCode(value as Dynamic)
    if m.canLinkRoku <> true or m.busy then return
    m.rokucode = normalizeRokuCode(value)
    if m.rokucode = ""
        m.status.text = "O código deve ter 10 números."
        providerLoginMenu(true)
        return
    end if
    m.status.text = "Conectando esta Roku..."
    startRequest("provider-link")
end sub

sub providerSelect()
    index = m.menu.itemSelected
    if index < 0 or index >= m.items.Count() then return
    if m.items[index].action = "$logout"
        m.timer.control = "stop"
        m.retry = ""
        startRequest("provider-logout")
        return
    end if
    if m.items[index].action = "$link"
        m.status.text = ""
        providerKeyboard("link")
        return
    end if
    m.sourceId = m.items[index].action
    m.status.text = ""
    providerKeyboard("username")
end sub

sub showRecovery(message as String)
    m.top.findNode("library").visible = false
    m.top.findNode("subscriptionContact").visible = false
    m.top.findNode("sectionHint").text = ""
    m.heading.visible = true
    m.heading.text = "Sua biblioteca"
    m.description.visible = true
    m.description.text = message
    m.status.visible = true
    m.status.text = ""
    content = CreateObject("roSGNode", "ContentNode")
    m.items = []
    providerAction(content, "Sair e trocar de conta", "$logout")
    m.menu.content = content
    m.menu.visible = true
    m.menu.SetFocus(true)
end sub

sub signedIn(token as String)
    m.token = token
    m.mediaAgent = invalid
    reportAuthentication()
    m.menu.visible = false
    m.top.findNode("subscriptionContact").visible = false
    m.heading.text = "Sua biblioteca"
    m.description.text = ""
    m.status.text = ""
    openHome()
end sub

sub providerResult(result as Object, operation as String)
    authenticating = operation = "provider-login" or operation = "provider-link"
    if operation = "provider-logout" or (result.status = 401 and not authenticating)
        if operation = "provider-logout" then m.pendingLink = invalid
        providerInit()
        return
    end if
    if operation = "provider-session"
        if result.status = 204
            providerInit()
        else if result.status = 200 and result.data <> invalid and result.token <> ""
            signedIn(result.token)
        else
            showRecovery("Aguardando conexão. Sua sessão continua salva.")
            retryLater("provider-session")
        end if
    else if authenticating
        if result.status = 200 and type(result.data) = "roAssociativeArray" and result.data.ok = true and validProviderSessionToken(result.token)
            signedIn(result.token)
        else
            linking = operation = "provider-link"
            m.status.text = providerLoginNotice(result, linking, m.canLinkRoku = true)
            providerLoginMenu(linking or result.status >= 500 or result.status = 429)
        end if
    else if operation = "provider-home" or operation = "provider-catalog" or operation = "provider-episodes" or operation = "provider-state"
        pageResult(operation, result)
    else if operation = "provider-save"
        if result.status = 200
            if m.saveCollection = "favorites" then m.selected.favorite = m.saveEnabled
            if m.saveCollection = "watchlist" then m.selected.listed = m.saveEnabled
            if m.collection = m.saveCollection and not m.saveEnabled
                loadPage()
            else
                actionIndex = m.detailActions.itemFocused
                renderDetailActions()
                if actionIndex >= 0 then m.detailActions.jumpToItem = actionIndex
                if m.liveInline then renderLiveControls()
            end if
        else
            setNotice("Não foi possível salvar.")
        end if
    else if operation = "provider-stop"
        completeLiveStop(result)
    else if operation = "provider-play" or operation = "provider-compat"
        playbackResult(result, operation = "provider-compat")
    end if
end sub
