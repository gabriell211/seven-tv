sub init()
    m.art = m.top.findNode("cardArt")
    m.title = m.top.findNode("cardTitle")
    m.fallback = m.top.findNode("artFallback")
    m.progress = m.top.findNode("progress")
    m.outline = m.top.findNode("outline")
    m.art.ObserveField("loadStatus", "updateArtStatus")
end sub

sub updateCard()
    entry = m.top.itemContent
    if entry = invalid
        m.art.uri = ""
        m.title.text = ""
        m.fallback.text = ""
        m.progress.width = 0
        return
    end if
    m.title.text = entry.title
    m.fallback.text = entry.title
    m.fallback.visible = true
    m.progress.width = Val(entry.shortDescriptionLine2)
    uri = entry.HDPosterUrl
    if uri = invalid or uri = "pkg:/icon.png" then uri = ""
    m.art.uri = uri
end sub

sub updateArtStatus()
    m.fallback.visible = m.art.loadStatus <> "ready"
end sub

sub updateCardFocus()
    focused = m.top.rowListHasFocus and m.top.rowFocusPercent >= 0.9 and m.top.focusPercent >= 0.9
    m.outline.color = "0x34264FFF"
    if focused then m.outline.color = "0xB07BFFFF"
end sub
