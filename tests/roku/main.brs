sub Main()
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.SetMessagePort(port)
    scene = screen.CreateScene("SevenScene")
    screen.Show()
    phase = 0
    for i = 1 to 100
        msg = wait(200,port)
        if scene.callFunc("stepTest",phase)
            phase = phase + 1
            if phase = 7
                print "ROKU_SCENE_OK"
                return
            end if
        end if
    end for
    print "FAIL phase "; phase
end sub
