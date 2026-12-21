sub init()
    m.top.functionName = "request"
end sub

sub request()
    op = m.top.operation
    id = "12345678-1234-1234-1234-123456789012"
    first = {id:id,kind:"series",title:"Capítulo 1",seriesTitle:"Minha Série",season:1,episode:1}
    second = {id:"22345678-1234-1234-1234-123456789012",kind:"series",title:"Capítulo 2",seriesTitle:"Minha Série",season:2,episode:1}
    if op = "readiness"
        m.top.result = {status:200,data:{providerLoginEnabled:true,providerRokuLink:true,providerSources:[{id:"infinity222",label:"Infinity"},{id:"digital",label:"Digital"}]}}
    else if op = "provider-session"
        m.top.result = {status:200,token:String(64,"a"),data:{state:"ready"}}
    else if op = "provider-link"
        if m.top.secret <> "0123456789"
            m.top.result = {status:401,data:{ok:false}}
            return
        end if
        m.top.secret = ""
        m.top.result = {status:200,token:String(64,"a"),data:{ok:true}}
    else if op = "provider-home"
        art = "/api/provider/items/" + id + "/art"
        series = [{title:"Minha Série",id:id,kind:"series",seriesTitle:"Minha Série",category:"Séries",episodeCount:2,artwork:art}]
        channels = [{title:"Canal",id:"32345678-1234-1234-1234-123456789012",kind:"live"}]
        movies = [{title:"Filme",id:"42345678-1234-1234-1234-123456789012",kind:"movies",artwork:"https://outside.invalid/image.png"}]
        progress = [{title:"Capítulo 1",id:id,kind:"series",seriesTitle:"Minha Série",season:1,episode:1,resumeAt:35,duration:140,artwork:art}]
        m.top.result = {status:200,data:{state:"ready",total:4,channels:channels,movies:movies,series:series,continueWatching:progress}}
    else if op = "provider-episodes"
        items = [first, second]
        if m.top.season = "2" then items = [second]
        if m.top.season = "1" then items = [first]
        m.top.result = {status:200,data:{items:items,seasons:[{season:1,count:1},{season:2,count:1}]}}
    else if op = "provider-play"
        if m.top.selectedId = id then print "ROKU_FIRST_OK"
        if m.top.selectedId = second.id then print "ROKU_LINK_OK"
        m.top.result = {status:502,data:{code:"provider_denied"}}
    else if op = "provider-compat"
        if Len(m.top.attempt) = 24 then print "ROKU_COMPAT_OK"
        m.top.result = {status:502,data:{code:"provider_denied"}}
    else if op = "provider-logout"
        m.top.result = {status:200,data:{ok:true}}
    else
        m.top.result = {status:200,data:{items:[],state:"ready",total:2,groups:[]}}
    end if
end sub
