sub init()
    m.art = m.top.findNode("cardArt")
    m.shade = m.top.findNode("cardShade")
    m.track = m.top.findNode("track")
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
        m.track.visible = false
        m.progress.width = 0
        return
    end if
    m.title.text = entry.title
    m.fallback.text = entry.title
    m.progress.width = 0
    if GetInterface(entry.shortDescriptionLine2, "ifString") <> invalid
        m.progress.width = Int(177 * Val(entry.shortDescriptionLine2) / 100)
    end if
    m.track.visible = m.progress.width > 0
    m.art.loadDisplayMode = "scaleToZoom"
    if entry.live = true then m.art.loadDisplayMode = "scaleToFit"
    uri = entry.HDPosterUrl
    if uri = invalid or uri = "pkg:/icon.png" then uri = ""
    m.art.uri = uri
    updateArtStatus()
end sub

sub updateArtStatus()
    ready = m.art.uri <> "" and m.art.loadStatus = "ready"
    m.fallback.visible = not ready
    m.title.visible = ready
    m.shade.visible = ready
end sub

sub updateCardFocus()
    focused = m.top.rowListHasFocus and m.top.rowFocusPercent >= 0.9 and m.top.focusPercent >= 0.9
    m.outline.color = "0x30293EFF"
    if focused then m.outline.color = "0xFFFFFFFF"
end sub
