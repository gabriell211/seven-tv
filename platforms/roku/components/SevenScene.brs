sub init()
    m.menu = m.top.findNode("menu")
    initLibrary()
    m.heading = m.top.findNode("heading")
    m.description = m.top.findNode("description")
    m.status = m.top.findNode("status")
    m.video = m.top.findNode("video")
    m.timer = m.top.findNode("pollTimer")
    m.timer.ObserveField("fire", "poll")
    m.menu.ObserveField("itemSelected", "selectItem")
    m.video.ObserveField("state", "videoState")
    m.token = ""
    m.provider = false
    m.secret = ""
    m.busy = false
    m.polls = 0
    m.items = []
    config = ParseJson(ReadAsciiFile("pkg:/config.json"))
    if config = invalid
        m.status.text = "Configuração indisponível."
        return
    end if
    m.origin = config.origin
    if m.origin = invalid or m.origin = ""
        m.status.text = "Endereço oficial ainda não configurado nesta versão."
        return
    end if
    if Left(m.origin, 8) <> "https://"
        m.status.text = "Endereço inválido."
        return
    end if
    m.description.text = "Abra " + m.origin + "/ativar.html no celular e confirme o código da sua TV."
    showActions()
    startRequest("readiness")
end sub

sub showActions()
    content = CreateObject("roSGNode", "ContentNode")
    item = content.CreateChild("ContentNode")
    item.title = "Gerar novo código"
    m.menu.content = content
    m.items = []
    m.menu.SetFocus(true)
end sub

sub startRequest(operation as String)
    if m.busy then return
    m.busy = true
    m.operation = operation
    m.task = CreateObject("roSGNode", "ApiTask")
    m.task.origin = m.origin
    m.task.operation = operation
    m.task.secret = m.secret
    m.task.token = m.token
    if m.provider
        m.task.username = m.username
        m.task.password = m.password
        m.task.kind = m.kind
        m.task.category = m.category
        m.task.query = m.query
        m.task.series = m.series
        m.task.cursor = m.cursor
        m.task.selectedId = m.selectedId
        m.task.stopPath = m.stopPath
        m.task.collection = m.collection
        m.task.enabled = m.saveEnabled
        m.task.saveCollection = m.saveCollection
    end if
    m.task.ObserveField("result", "requestFinished")
    m.task.control = "RUN"
end sub

sub poll()
    if m.provider
        if not m.busy then startRequest("provider-catalog")
        return
    end if
    if m.secret = "" or m.busy then return
    if m.polls >= 120
        m.secret = ""
        m.status.text = "Código expirado. Gere outro."
        return
    end if
    m.polls = m.polls + 1
    startRequest("poll")
end sub

sub requestFinished()
    result = m.task.result
    operation = m.operation
    m.busy = false
    m.task.UnobserveField("result")
    m.task = invalid
    if operation = "readiness"
        if result.data <> invalid
            if result.data.providerLoginEnabled = true
                m.provider = true
                providerInit()
                return
            end if
        end if
        startRequest("start")
        return
    end if
    if m.provider
        providerResult(result, operation)
        return
    end if
    if operation = "start"
        if result.status = 201 and result.data <> invalid
            m.secret = result.data.secret
            m.heading.text = "Código: " + result.data.code
            m.status.text = "Aguardando autorização. O código vale por 10 minutos."
            m.polls = 0
            m.timer.control = "start"
        else
            m.status.text = "Não foi possível gerar o código. Tente novamente."
        end if
    else if operation = "poll"
        if result.status = 200 and result.data <> invalid
            if result.data.state = "authorized"
                m.token = result.data.token
                m.secret = ""
                m.heading.text = "Seven TV"
                m.description.text = "Carregando biblioteca..."
                startRequest("catalog")
                return
            else if result.data.state = "expired"
                m.secret = ""
                m.status.text = "Código expirado. Gere outro."
                return
            end if
        end if
        if result.status = 429
            m.status.text = "Limite de consultas. Gere outro código mais tarde."
            m.secret = ""
            return
        end if
        m.timer.control = "start"
    else if operation = "catalog"
        if result.status = 200 and result.data <> invalid
            showCatalog(result.data)
        else
            m.status.text = "Biblioteca indisponível. Confira sua assinatura."
            showCatalog({items: []})
            if result.status = 401
                m.token = ""
                m.heading.text = "Ativar televisão"
                showActions()
            end if
        end if
    end if
end sub

sub showCatalog(data as Object)
    m.heading.text = "Biblioteca"
    m.description.text = "Selecione um canal ou filme disponível."
    content = CreateObject("roSGNode", "ContentNode")
    m.items = []
    for each entry in data.items
        if entry.playable = true and entry.has_seasons <> true
            item = content.CreateChild("ContentNode")
            item.title = entry.title
            m.items.Push(entry)
        end if
    end for
    refresh = content.CreateChild("ContentNode")
    refresh.title = "Atualizar biblioteca"
    m.menu.content = content
    m.menu.SetFocus(true)
    if m.items.Count() = 0 then m.status.text = "Nenhum título disponível para reprodução."
    if m.items.Count() > 0 then m.status.text = "Primeira página de títulos disponíveis."
end sub

sub selectItem()
    if m.busy then return
    if m.provider
        providerSelect()
        return
    end if
    if m.token = ""
        m.timer.control = "stop"
        m.secret = ""
        startRequest("start")
        return
    end if
    index = m.menu.itemSelected
    if index >= m.items.Count()
        startRequest("catalog")
        return
    end if
    entry = m.items[index]
    uuid = CreateObject("roRegex", "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", "")
    if not uuid.IsMatch(entry.id) then return
    content = CreateObject("roSGNode", "ContentNode")
    if entry.kind = "live"
        content.url = m.origin + "/api/live/" + entry.id + "/index.m3u8"
        content.streamFormat = "hls"
    else
        content.url = m.origin + "/api/playback/" + entry.id + "/media"
        content.streamFormat = "mp4"
    end if
    content.title = entry.title
    content.HttpCertificatesFile = "common:/certs/ca-bundle.crt"
    content.HttpCookies = ["dom=" + Mid(m.origin, 9) + ";path=/;name=__Host-seven_tv;val=" + m.token + ";"]
    m.video.content = content
    m.video.visible = true
    m.video.SetFocus(true)
    m.video.control = "play"
end sub

sub videoState()
    if m.video.state = "error" and m.provider
        m.refreshAfterStop = true
        stopVideo()
        if not m.busy
            m.refreshAfterStop = false
            startRequest("provider-catalog")
        end if
        return
    end if
    if m.video.state = "finished" or m.video.state = "error"
        stopVideo()
    end if
end sub

sub stopVideo()
    if m.provider and m.stopPath <> "" and not m.busy then startRequest("provider-stop")
    m.video.control = "stop"
    m.video.visible = false
    m.video.content = invalid
    if m.provider and m.top.findNode("library").visible
        focusCatalog()
    else
        m.menu.SetFocus(true)
    end if
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if press and key = "back" and m.video.visible
        stopVideo()
        return true
    end if
    if press and m.provider and not m.video.visible and m.top.findNode("library").visible then return libraryKey(key)
    return false
end function
