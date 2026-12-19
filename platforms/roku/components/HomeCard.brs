sub init()
    m.art = m.top.findNode("cardArt")
    m.title = m.top.findNode("cardTitle")
    m.outline = m.top.findNode("outline")
end sub

sub updateCard()
    entry = m.top.itemContent
    if entry = invalid
        m.art.uri = "pkg:/icon.png"
        m.title.text = ""
        return
    end if
    m.title.text = entry.title
    uri = entry.HDPosterUrl
    if uri = invalid or uri = "" then uri = "pkg:/icon.png"
    m.art.uri = uri
end sub

sub updateCardFocus()
    focused = m.top.rowListHasFocus and m.top.rowFocusPercent >= 0.9 and m.top.focusPercent >= 0.9
    m.outline.color = "0x34264FFF"
    if focused then m.outline.color = "0xB07BFFFF"
end sub
