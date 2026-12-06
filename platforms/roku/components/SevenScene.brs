sub init()
    m.menu = m.top.findNode("menu")
    m.heading = m.top.findNode("heading")
    m.description = m.top.findNode("description")
    m.status = m.top.findNode("status")
    m.video = m.top.findNode("video")
    content = CreateObject("roSGNode", "ContentNode")
    for each title in ["Início", "Canais ao vivo", "Filmes", "Séries", "Infantil", "Esportes", "Favoritos", "Minha Lista", "Configurações", "Vídeo de teste"]
        item = content.CreateChild("ContentNode")
        item.title = title
    end for
    m.menu.content = content
    m.menu.numRows = 10
    m.menu.ObserveField("itemSelected", "selectItem")
    m.video.ObserveField("state", "videoState")
    m.menu.SetFocus(true)
end sub

sub selectItem()
    index = m.menu.itemSelected
    item = m.menu.content.GetChild(index)
    if item = invalid then return
    m.heading.text = item.title
    m.description.text = "Seven TV - Demonstração"
    m.status.text = "Catálogo e conta real ainda não conectados."
    if index = 9
        videoContent = CreateObject("roSGNode", "ContentNode")
        videoContent.url = "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"
        videoContent.streamFormat = "mp4"
        m.video.content = videoContent
        m.video.visible = true
        m.video.SetFocus(true)
        m.video.control = "play"
    end if
end sub

sub videoState()
    if m.video.state = "finished" or m.video.state = "error"
        stopVideo()
    end if
end sub

sub stopVideo()
    m.video.control = "stop"
    m.video.visible = false
    m.menu.SetFocus(true)
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if press and key = "back" and m.video.visible
        stopVideo()
        return true
    end if
    return false
end function
