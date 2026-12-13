"""Run in the BrightScript interpreter with isolated registry and synthetic media only."""
import os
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

with tempfile.TemporaryDirectory() as temp:
    run([tests / 'protocol.brs', components / 'ProviderProtocol.brs', components / 'ProviderSession.brs'],
        ['ROKU_PROTOCOL_OK'], temp)
    package = Path(temp) / 'scene.zip'
    with ZipFile(root / 'dist/seven-tv-roku.zip') as source, ZipFile(package, 'w', ZIP_DEFLATED) as target:
        for name in source.namelist():
            data = source.read(name)
            if name == 'components/ApiTask.brs':
                data = (tests / 'MockTask.brs').read_bytes()
            elif name == 'components/SevenScene.xml':
                data = data.replace(b'<children>', b'<interface><function name="stepTest"/></interface><children>')
            elif name == 'components/SevenScene.brs':
                data += b'\n' + (tests / 'scene.brs').read_bytes()
            elif name == 'source/main.brs':
                data = (tests / 'main.brs').read_bytes()
            target.writestr(name, data)
    run(['-t', package], ['ROKU_SCENE_OK', 'ROKU_FIRST_OK', 'ROKU_COMPAT_OK'], temp)
