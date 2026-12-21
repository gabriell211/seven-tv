' Shared by Scene and ApiTask. All media paths are relative to the packaged server.
function validItemId(value as Dynamic) as Boolean
    if GetInterface(value, "ifString") = invalid then return false
    return CreateObject("roRegex", "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", "").IsMatch(value)
end function

function validSourceId(value as Dynamic) as Boolean
    if GetInterface(value, "ifString") = invalid then return false
    return CreateObject("roRegex", "^[a-z][a-z0-9-]{0,31}$", "").IsMatch(value)
end function

function loginOptions(sources as Dynamic) as Object
    choices = [{id: "", label: "Principal"}]
    if type(sources) <> "roArray" then return choices
    for each source in sources
        if type(source) = "roAssociativeArray" and validSourceId(source.id)
            if GetInterface(source.label, "ifString") <> invalid and Len(source.label) > 0
                choices.Push({id: source.id, label: Left(source.label, 28)})
            end if
        end if
        if choices.Count() = 6 then exit for
    end for
    return choices
end function

function normalizeRokuCode(value as Dynamic) as String
    if GetInterface(value, "ifString") = invalid then return ""
    digits = value.Trim()
    if not CreateObject("roRegex", "^[0-9]{5}[ -]?[0-9]{5}$", "").IsMatch(digits) then return ""
    return Left(digits, 5) + Right(digits, 5)
end function

function providerLoginNotice(result as Object, linking as Boolean, canLink as Boolean) as String
    if result.status = 429 then return "Muitas tentativas. Aguarde um minuto."
    if result.status = 200 then return "A TV não recebeu uma sessão válida. Tente novamente."
    if result.status <= 0 then return "Sem resposta do Seven TV. Verifique a conexão."
    if result.status = 403 then return "O Seven TV recusou a conexão (403)."
    if linking
        if result.status = 401 or result.status = 422 then return "Código inválido, usado ou expirado. Gere outro no site."
        return "Não foi possível conectar a TV. Tente novamente mais tarde."
    end if
    if result.status = 401 or result.status = 400 then return "Confira a fonte, o usuário e a senha."
    if type(result.data) = "roAssociativeArray" and result.data.code = "provider_busy" then return "Seven TV ocupado. Aguarde um minuto."
    if canLink then return "A fonte não respondeu. Use o código do site ou tente mais tarde."
    return "Fonte indisponível. Tente novamente mais tarde."
end function

function loginBody(username as String, password as String, source as String) as String
    body = {username: username, password: password}
    if source <> ""
        if not validSourceId(source) then return ""
        body.source = source
    end if
    return FormatJson(body)
end function

function validPlayback(data as Dynamic, itemId as String, compatibility as Boolean) as Boolean
    if type(data) <> "roAssociativeArray" or not validItemId(itemId) then return false
    if GetInterface(data.url, "ifString") = invalid then return false
    if data.type = "mp4" and not compatibility
        return data.url = "/api/provider/items/" + itemId + "/media"
    end if
    if data.type <> "hls" then return false
    prefix = "/api/provider/streams/"
    streamId = Mid(data.url, Len(prefix) + 1, 36)
    if not validItemId(streamId) then return false
    return data.url = prefix + streamId + "/index.m3u8" and data.stop = prefix + streamId + "/stop"
end function

function newAttempt() as String
    ' Correlates a media response with its fallback. This is not an authorization token.
    value = ""
    for i = 1 to 24
        value = value + Mid("0123456789abcdef", Rnd(16), 1)
    end for
    return value
end function

function validAttempt(value as String) as Boolean
    return CreateObject("roRegex", "^[a-f0-9]{24}$", "").IsMatch(value)
end function

function isSeriesFolder(item as Dynamic) as Boolean
    if type(item) <> "roAssociativeArray" then return false
    return item.kind = "series" and item.seriesTitle <> invalid and item.seriesTitle <> "" and item.episodeCount <> invalid
end function

function episodeAfter(item as Object, candidate as Dynamic) as Dynamic
    if item.kind <> "series" or type(candidate) <> "roAssociativeArray" then return invalid
    if candidate.kind <> "series" or not validItemId(candidate.id) or candidate.id = item.id then return invalid
    if GetInterface(candidate.title, "ifString") = invalid or candidate.title = "" then return invalid
    if GetInterface(candidate.seriesTitle, "ifString") = invalid or candidate.seriesTitle = "" then return invalid
    ' Launches by ID have no series metadata until the server resolves them.
    if item.seriesTitle <> invalid and candidate.seriesTitle <> item.seriesTitle then return invalid
    if GetInterface(candidate.season, "ifInt") = invalid or GetInterface(candidate.episode, "ifInt") = invalid then return invalid
    if item.season <> invalid and item.episode <> invalid
        if candidate.season < item.season then return invalid
        if candidate.season = item.season and candidate.episode <= item.episode then return invalid
    end if
    return candidate
end function

function shouldConvert(format as String, started as Boolean, converted as Boolean, live as Boolean) as Boolean
    return format = "mp4" and not started and not converted and not live
end function

function canSavePosition(position as Float, duration as Float) as Boolean
    return position >= 0 and duration > 0 and duration <= 172800 and position <= duration + 1
end function

function readyMode(result as Object) as String
    if result.status <> 200 or type(result.data) <> "roAssociativeArray" then return "retry"
    if result.data.providerLoginEnabled = true then return "provider"
    if result.data.loginEnabled = true then return "pairing"
    return "retry"
end function

' Only accept identifiers. The signed-in account resolves the media on the server.
function parseLaunch(launchData as Dynamic) as Dynamic
    if type(launchData) <> "roAssociativeArray" then return invalid
    if not validItemId(launchData.contentId) then return invalid
    if GetInterface(launchData.mediaType, "ifString") = invalid then return invalid
    media = LCase(launchData.mediaType)
    kind = ""
    if media = "movie" then kind = "movies"
    if media = "episode" or media = "series" then kind = "series"
    if media = "livefeed" then kind = "live"
    if kind = "" then return invalid
    return {id:launchData.contentId, kind:kind, title:"Seven TV", folder:(media = "series")}
end function
