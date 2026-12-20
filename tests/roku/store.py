"""Exercise the assembled, unsigned test ZIP without using a real account."""
import json
import re
import struct
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from pathlib import Path

root = Path(__file__).resolve().parents[2]
with ZipFile(root / 'dist/seven-tv-roku-store-test.zip') as app:
    assert app.testzip() is None
    assert len(app.namelist()) == len(set(app.namelist()))
    assert 'subscription-qr.png' not in app.namelist()
    assert 'source/main.brs' in app.namelist()
    assert json.loads(app.read('config.json'))['store'] is True
    manifest = dict(row.split('=',1) for row in app.read('manifest').decode().splitlines())
    assert manifest['major_version'] == '0' and manifest['minor_version'] == '5' and manifest['build_version'] == '8'
    assert 'components/ProviderHome.brs' in app.namelist()
    assert 'components/HomeCard.xml' in app.namelist()
    assert b'itemComponentName="HomeCard"' in app.read('components/SevenScene.xml')
    assert 'components/ProviderLive.brs' in app.namelist()
    assert 'components/PlaybackSupport.brs' in app.namelist()
    for name in ('cinema-shade', 'action', 'card-frame', 'card-mask', 'card-focus'):
        assert app.read(f'ui/{name}.png').startswith(b'\x89PNG\r\n\x1a\n')
    assert 'components/Presentation.brs' in app.namelist()
    for filename in ('hero-shade.png', 'card-shade.png', 'icon.png'):
        assert app.read(filename).startswith(b'\x89PNG\r\n\x1a\n')
    assert 'loader.png' in app.namelist() and 'icon.png' in app.namelist()
    for kind in ('network', 'channel', 'movie', 'episode'):
        assert app.read(f'images/error-{kind}.jpg').startswith(b'\xff\xd8\xff')
    scene = ET.fromstring(app.read('components/SevenScene.xml'))
    nodes = {node.get('id'): node.tag for node in scene.iter() if node.get('id')}
    for index in range(9):
        assert nodes.get(f'navIcon{index}') == 'Poster'
    assert scene.find(".//*[@id='posterGrid']").get('numColumns') == '6'
    for name, tag in [('nav', 'LabelList'), ('homeHero', 'Group'), ('homeList', 'RowList'),
                      ('settingsPanel', 'Group'), ('channelList', 'LabelList'), ('video', 'Video'),
                      ('livePanel', 'Group'), ('liveNow', 'Label'), ('liveNext', 'Label'),
                      ('catalogFilter', 'LabelList'), ('playbackAlert', 'Group'), ('retryVideoTimer', 'Timer'),
                      ('detailPane', 'Group'), ('heroActions', 'Group'), ('heroDelay', 'Timer'),
                      ('heroFade', 'Animation'), ('nextEpisodeName', 'Label'), ('upNextClock', 'Timer')]:
        assert nodes.get(name) == tag, name
    assert not any(name.lower().endswith(('.html', '.htm')) for name in app.namelist())
    assert manifest['supports_input_launch'] == '1'
    assert manifest['rsg_version'] == '1.3'
    assert manifest['sg_component_libs_required'] == 'roku_analytics'
    for key, size in [('mm_icon_focus_hd',(290,218)), ('mm_icon_focus_fhd',(540,405)),
                      ('splash_screen_hd',(1280,720)), ('splash_screen_fhd',(1920,1080))]:
        data = app.read(manifest[key].removeprefix('pkg:/'))
        assert struct.unpack('>IIBB', data[16:26]) == (*size,8,2)
    assert app.read('images/icon-fhd.png') == (root/'dist/Seven-TV-540x405.png').read_bytes()
    for name in app.namelist():
        if name.endswith('.xml'):
            xml = ET.fromstring(app.read(name))
            ids = [el.attrib['id'] for el in xml.iter() if 'id' in el.attrib]
            assert len(ids) == len(set(ids)), name
            scripts = [app.read(el.attrib['uri'][5:]).decode() for el in xml.findall('script')]
            code = '\n'.join(scripts)
            for node in re.findall(r'\.findNode\("([^"]+)"\)', code, re.I):
                assert node in ids, (name, node)
            declarations = re.findall(r'^\s*(?:sub|function)\s+(\w+)\(', code, re.I | re.M)
            handlers = {f.lower() for f in declarations}
            assert len(handlers) == len(declarations), name
            for callback in re.findall(r'\.observeField\("[^"]+",\s*"([^"]+)"\)', code, re.I):
                assert callback.lower() in handlers, (name, callback)
            for element in xml.iter():
                if 'onChange' in element.attrib:
                    assert element.attrib['onChange'].lower() in handlers
                if 'fieldToInterp' in element.attrib:
                    assert element.attrib['fieldToInterp'].split('.')[0] in ids
                uri = element.get('uri','')
                if uri.startswith('pkg:/'):
                    assert uri[5:] in app.namelist(), uri
        if name.endswith(('.xml', '.brs')):
            content = app.read(name).lower()
            assert all(x not in content for x in (b'subscription-qr', b'whatsapp', b'steptest', b'mocktask'))
print('ROKU_STORE_ARCHIVE_OK')
