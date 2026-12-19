' All four rows share the account's existing Home response. Never cache across sessions.
sub initHome()
    m.homeList = m.top.findNode("homeList")
    m.homeList.ObserveField("rowItemFocused", "homeItemFocused")
    m.homeList.ObserveField("rowItemSelected", "homeItemSelected")
    m.homeRows = [[], [], [], []]
    m.homeFocus = [0, 0]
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
        rows.Push(row)
    end for
    return rows
end function

function homeHasItems(rows as Object) as Boolean
    for each row in rows
        if row.Count() > 0 then return true
    end for
    return false
end function

sub showHomeSurface()
    showLibraryChrome()
    m.top.findNode("homePanel").visible = true
    m.top.findNode("categoryPanel").visible = false
    m.top.findNode("categoryTitle").visible = false
    m.categories.visible = false
    m.top.findNode("catalogTitle").visible = false
    m.top.findNode("pageInfo").visible = false
    m.top.findNode("catalogStatus").translation = [245, 149]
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
    if prior[0] >= 0 and prior[0] < m.homeRows.Count()
        oldRow = m.homeRows[prior[0]]
        if prior[1] >= 0 and prior[1] < oldRow.Count() then priorId = oldRow[prior[1]].id
    end if
    m.homeRows = homeRows(m.home)
    labels = ["Continuar assistindo", "Canais em destaque", "Filmes em destaque", "Séries em destaque"]
    nodes = CreateObject("roSGNode", "ContentNode")
    waiting = m.home = invalid
    if m.home <> invalid then waiting = m.home.state = "loading"
    for i = 0 to labels.Count() - 1
        rowNode = nodes.CreateChild("ContentNode")
        rowNode.title = labels[i]
        for each entry in m.homeRows[i]
            appendLibraryItem(rowNode, entry)
        end for
        if m.homeRows[i].Count() = 0
            empty = rowNode.CreateChild("ContentNode")
            empty.title = "Sem títulos"
            if waiting then empty.title = "Carregando..."
            empty.HDPosterUrl = "pkg:/icon.png"
        end if
    end for
    row = prior[0]
    col = prior[1]
    if row < 0 or row >= m.homeRows.Count() then row = 0
    if m.homeRows[row].Count() = 0 and homeHasItems(m.homeRows)
        for i = 0 to m.homeRows.Count() - 1
            if m.homeRows[i].Count() > 0
                row = i
                col = 0
                exit for
            end if
        end for
    end if
    if col < 0 or col >= m.homeRows[row].Count() then col = 0
    if priorId <> "" and row = prior[0]
        for i = 0 to m.homeRows[row].Count() - 1
            if m.homeRows[row][i].id = priorId
                col = i
                exit for
            end if
        end for
    end if
    m.renderingHome = true
    m.homeList.SetHttpAgent(libraryHttp())
    m.top.findNode("detailArt").SetHttpAgent(libraryHttp())
    m.homeList.content = nodes
    m.homeList.jumpToRowItem = [row, col]
    m.renderingHome = false
    selectHomeItem([row, col], false)
    if waiting and homeHasItems(m.homeRows)
        setNotice("Atualizando sua biblioteca...")
    else if waiting
        setNotice("Carregando sua biblioteca...")
    else if not homeHasItems(m.homeRows)
        setNotice("Nenhum título disponível nesta conta.")
    else if not m.mediaAgent.confirmed
        setNotice("Capas: sessão não confirmada.")
    else
        setNotice("Explore as seções com o controle remoto.")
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
    keys = homeKeys()
    m.homeSection = keys[row]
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
