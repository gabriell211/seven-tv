sub expect(condition as Boolean, label as String)
    if not condition then print "FAIL "; label
end sub

sub Main()
    expect(readyMode({status:200,data:{loginEnabled:true}}) = "pairing", "pairing without provider")
    expect(readyMode({status:200,data:{loginEnabled:true,providerLoginEnabled:true}}) = "provider", "provider preference")
    expect(readyMode({status:503}) = "retry", "retry during network startup")
    options = loginOptions([{id:"infinity222",label:"Infinity 222"},{id:"https://elsewhere.test",label:"Other"},invalid])
    expect(options.Count() = 1 and options[0].id = "infinity222", "authorized source choices")
    expect(loginOptions(invalid).Count() = 0, "no unconfigured source")
    expect(ParseJson(loginBody("test","pw","")).source = invalid, "primary omits source")
    expect(ParseJson(loginBody("test","pw","infinity222")).source = "infinity222", "configured source")
    expect(loginBody("test","pw","https://anything.test") = "", "no arbitrary origins")
    origin = "https://roku.example.test"
    token = String(64, "b")
    expect(not validProviderSessionOrigin("http://roku.example.test"), "require HTTPS")
    expect(not validProviderSessionOrigin(origin + "/path"), "require canonical origin")
    expect(not persistProviderSession(origin, "not-a-token"), "invalid token")
    expect(persistProviderSession(origin,token), "persist")
    expect(readProviderSession(origin) = token,"restart")
    expect(readProviderSession("https://other.example.test") = "", "isolation")
    expect(forgetProviderSession() and readProviderSession(origin) = "", "clear on logout")
    id = "12345678-1234-1234-1234-123456789012"
    expect(parseLaunch(invalid) = invalid and parseLaunch({}) = invalid, "missing parameters")
    expect(parseLaunch({contentId:"https://outside.test",mediaType:"movie"}) = invalid, "reject URLs")
    expect(parseLaunch({contentId:id,mediaType:[]}) = invalid, "invalid type")
    expect(parseLaunch({contentId:id,mediaType:"other"}) = invalid, "unsupported media")
    expect(parseLaunch({contentId:id,mediaType:"movie"}).kind = "movies", "movie launch")
    expect(parseLaunch({contentId:id,mediaType:"liveFeed"}).kind = "live", "live launch")
    expect(parseLaunch({contentId:id,mediaType:"series"}).folder, "series folder")
    expect(not parseLaunch({contentId:id,mediaType:"episode"}).folder, "single episode")
    mp4 = {type:"mp4",url:"/api/provider/items/" + id + "/media"}
    stream = "/api/provider/streams/" + id
    hls = {type:"hls",url:stream + "/index.m3u8",stop:stream + "/stop"}
    expect(validPlayback(mp4,id,false), "direct movie")
    expect(validPlayback(hls,id,true), "HLS compatibility")
    expect(not validPlayback(mp4,id,true), "no fallback loop")
    expect(not validPlayback(mp4,"22345678-1234-1234-1234-123456789012",false), "wrong item")
    mp4.url = origin + mp4.url
    expect(not validPlayback(mp4,id,false),"never send cookie to absolute URL")
    hls.stop = stream + "/stop?extra=1"
    expect(not validPlayback(hls,id,false),"mismatched cleanup")
    expect(validAttempt(newAttempt()) and not validAttempt("invalid"), "media attempt")
    expect(shouldConvert("mp4",false,false,false), "conversion")
    expect(not shouldConvert("mp4",false,true,false), "one conversion")
    expect(not shouldConvert("mp4",true,false,false), "do not restart a playing film")
    expect(not shouldConvert("hls",false,false,true), "no live conversion")
    expect(canSavePosition(8,10) and not canSavePosition(20,10) and not canSavePosition(0,0), "bookmark bounds")
    current = {id:id,kind:"series",seriesTitle:"Sul",season:1,episode:40}
    candidate = {id:"32345678-1234-1234-1234-123456789012",kind:"series",title:"Sul 2",seriesTitle:"Sul",season:2,episode:1}
    expect(episodeAfter(current,candidate) <> invalid, "next season")
    expect(episodeAfter(current,invalid) = invalid, "last episode")
    expect(episodeAfter({kind:"movies",id:id},candidate) = invalid, "movie")
    expect(episodeAfter({kind:"series",id:id},candidate) <> invalid, "launch by ID")
    candidate.seriesTitle = "Norte"
    expect(episodeAfter(current,candidate) = invalid, "unrelated series")
    candidate.seriesTitle = "Sul"
    candidate.season = 1
    expect(episodeAfter(current,candidate) = invalid, "no loop")
    expect(normalizeRokuCode("01234 56789") = "0123456789", "site code spacing")
    expect(normalizeRokuCode("0123456789") = "0123456789", "keep leading zero")
    expect(normalizeRokuCode("not-valid!") = "" and normalizeRokuCode(invalid) = "", "reject invalid code")
    expect(normalizeRokuCode("12345-123456") = "" and normalizeRokuCode("012345678") = "", "wrong code length")
    expect(Instr(1,providerLoginNotice({status:503},false,true),"código") > 0,"offer site during outage")
    expect(Instr(1,providerLoginNotice({status:503},false,false),"código") = 0,"older server")
    expect(Instr(1,providerLoginNotice({status:200},false,true),"sessão") > 0,"missing session")
    expect(Instr(1,providerLoginNotice({status:429},false,true),"minuto") > 0,"throttle")
    rawCookie = "__Host-seven_tv_provider=" + token
    expect(providerCookieFromHeaders([{"Set-Cookie":" name=other"},{"set-cookie":"  "+rawCookie+"; Path=/; Secure"}]) = token,"header spacing")
    expect(providerCookieFromHeaders([{"Set-Cookie":"x"+rawCookie}]) = "","other cookie")
    expect(providerCookieFromHeaders([invalid,{"set-cookie":rawCookie+"0"}]) = "","cookie length")
    expect(providerCookieFromHeaders(invalid) = "" and not validProviderSessionToken(invalid),"no token")
    print "ROKU_PROTOCOL_OK"
end sub
