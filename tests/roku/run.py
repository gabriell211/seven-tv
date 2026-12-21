"""Run in the BrightScript interpreter with isolated registry and synthetic media only."""
import os
import argparse
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

tests = Path(__file__).resolve().parent
root = tests.parents[1]
components = root / 'platforms/roku/components'
cli = os.environ.get("BRS_CLI", "brs-cli")

def run(args, expected, cwd):
    result = subprocess.run([cli, *args], capture_output=True, text=True, timeout=45, cwd=cwd)
    output = result.stdout + result.stderr
    print(output)
    if result.returncode or 'FAIL' in output or not all(output.count(mark) == 1 for mark in expected):
        raise SystemExit('Roku simulation failed')

parser = argparse.ArgumentParser()
parser.add_argument('--store', action='store_true')
store = parser.parse_args().store
source_name = 'seven-tv-roku-store-test.zip' if store else 'seven-tv-roku.zip'
def simulate(temp, cold=False, live=False):
    package = Path(temp) / 'scene.zip'
    with ZipFile(root / 'dist' / source_name) as source, ZipFile(package, 'w', ZIP_DEFLATED) as target:
        for name in source.namelist():
            data = source.read(name)
            if name == 'components/ApiTask.brs':
                data = (tests / 'MockTask.brs').read_bytes()
                if cold:
                    data = data.replace(b'{status:200,token:String(64,"a"),data:{state:"ready"}}', b'{status:204}')
            elif name == 'components/SevenScene.xml':
                data = data.replace(b'</interface>', b'<function name="stepTest"/></interface>')
            elif name == 'components/SevenScene.brs':
                if live:
                    # Keep the real requestFinished/state machine but deliver synthetic API
                    # results synchronously after bootstrap; no remote media/Task concurrency.
                    data = data.replace(b'sub startRequest(operation as String)\n',
                        b'sub startRequest(operation as String)\n'
                        b'    if m.testLive = true\n'
                        b'        if m.busy then return\n'
                        b'        m.busy = true\n'
                        b'        m.operation = operation\n'
                        b'        m.task = {result:invalid,stopPath:m.stopPath,unobserveField:fakeUnobserve}\n'
                        b'        return\n'
                        b'    end if\n')
                data += b'\n' + (tests / ('cold.brs' if cold else 'live.brs' if live else 'scene.brs')).read_bytes()
            elif name == 'source/main.brs':
                data = (tests / 'main.brs').read_bytes()
                if live:
                    data = data.replace(b'if phase = 8', b'if phase = 1')
                if cold:
                    data = data.replace(b'if phase = 8', b'if phase = 3')
                    data = data.replace(b'screen.Show()', b'scene.launchRequest = {mediaType:"series",contentId:"12345678-1234-1234-1234-123456789012"}\n    screen.Show()')
            target.writestr(name, data)
    if live:
        run(['-t', package], ['ROKU_SCENE_OK', 'ROKU_LIVE_FLOW_OK'], temp)
        return
    marks = ['ROKU_SCENE_OK', 'ROKU_FIRST_OK', 'ROKU_COLD_OK' if cold else 'ROKU_COMPAT_OK']
    if not cold:
        marks += ['ROKU_MEDIA_OK', 'ROKU_HOME_FOCUS_OK']
    if store and not cold:
        marks += ['ROKU_LINK_OK']
    run(['-t', package], marks, temp)


with tempfile.TemporaryDirectory() as temp:
    run([tests / 'protocol.brs', components / 'ProviderProtocol.brs', components / 'ProviderSession.brs'],
        ['ROKU_PROTOCOL_OK'], temp)
    simulate(temp)
    simulate(temp, live=True)
    if store:
        simulate(temp, cold=True)
