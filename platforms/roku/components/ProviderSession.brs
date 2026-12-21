' Called by ApiTask. The server validates the recovered cookie before opening the catalog.
function readProviderSession(origin as String) as String
    try
        if not validProviderSessionOrigin(origin) then return ""
        section = CreateObject("roRegistrySection", "SevenTVProvider")
        if section = invalid then return ""
        if not section.Exists("sessionV1") then return ""
        saved = section.Read("sessionV1")
        if saved = invalid then return ""
        prefix = origin + "|"
        if Len(saved) <> Len(prefix) + 64 then return ""
        if Left(saved, Len(prefix)) <> prefix then return ""
        token = Right(saved, 64)
        if validProviderSessionToken(token) then return token
    catch failure
        return ""
    end try
    return ""
end function

function providerCookieFromHeaders(headers as Dynamic) as String
    if type(headers) <> "roArray" then return ""
    pattern = CreateObject("roRegex", "^__Host-seven_tv_provider=([a-f0-9]{64})(;|$)", "")
    for each header in headers
        if type(header) = "roAssociativeArray"
            for each name in header
                if LCase(name) = "set-cookie" and GetInterface(header[name], "ifString") <> invalid
                    matched = pattern.Match(header[name].Trim())
                    if matched.Count() > 1 then return matched[1]
                end if
            end for
        end if
    end for
    return ""
end function

function persistProviderSession(origin as String, token as String) as Boolean
    try
        if not validProviderSessionOrigin(origin) then return false
        if not validProviderSessionToken(token) then return false
        section = CreateObject("roRegistrySection", "SevenTVProvider")
        if section = invalid then return false
        ' One value keeps the token and its exact HTTPS origin together.
        if not section.Write("sessionV1", origin + "|" + token) then return false
        return section.Flush()
    catch failure
        return false
    end try
end function

function forgetProviderSession() as Boolean
    try
        section = CreateObject("roRegistrySection", "SevenTVProvider")
        if section = invalid then return false
        if section.Exists("sessionV1")
            if not section.Delete("sessionV1") then return false
        end if
        return section.Flush()
    catch failure
        return false
    end try
end function

function validProviderSessionOrigin(origin as String) as Boolean
    if Len(origin) > 261 then return false
    labelPattern = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    pattern = CreateObject("roRegex", "^https://" + labelPattern + "(?:[.]" + labelPattern + ")*$", "")
    return pattern.IsMatch(origin) and Instr(1, origin, Chr(10)) = 0
end function

function validProviderSessionToken(token as Dynamic) as Boolean
    if GetInterface(token, "ifString") = invalid then return false
    if Len(token) <> 64 then return false
    pattern = CreateObject("roRegex", "^[a-f0-9]{64}$", "")
    return pattern.IsMatch(token)
end function
