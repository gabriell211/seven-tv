"""Assemble the unsigned Roku Store test build. Signing happens on a Roku device."""
import io
import json
from pathlib import Path
import struct
import subprocess
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
ART = {
    'mm_icon_focus_hd': ('icon-hd.png', 290, 218),
    'mm_icon_focus_fhd': ('icon-fhd.png', 540, 405),
    'splash_screen_hd': ('splash-hd.png', 1280, 720),
    'splash_screen_fhd': ('splash-fhd.png', 1920, 1080),
}


def artwork(width, height, splash):
    logo = (ROOT / 'apps/web/seven-logo.svg').read_text(encoding='utf-8')
    mark = logo.split('>', 1)[1].split('</svg>')[0]
    view = '0 0 1280 720' if splash else '0 0 540 405'
    transform = 'translate(320 266) scale(2.85)' if splash else 'translate(174 54) scale(3)'
    x, y, size, anchor = (527, 396, 94, 'start') if splash else (270, 325, 64, 'middle')
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}" width="{width}" height="{height}">
      <defs><radialGradient id="glow" cx="50%" cy="44%" r="65%">
      <stop stop-color="#321958"/><stop offset="1" stop-color="#0c0b17"/>
      </radialGradient></defs>
      <rect x="-4" y="-4" width="101%" height="102%" fill="url(#glow)"/>
      <g transform="{transform}">{mark}</g>
      <text x="{x}" y="{y}" font-family="DejaVu Sans" font-size="{size}" font-weight="bold"
            letter-spacing="-2.5" text-anchor="{anchor}" fill="white">Seven TV</text>
    </svg>'''
    image = subprocess.run(
        ['inkscape', '--pipe', '--export-type=png', '--export-png-color-mode=RGB_8',
         '--export-filename=-', '--export-background=#0c0b17', '--export-background-opacity=1'],
        input=svg.encode(), stdout=subprocess.PIPE, check=True, timeout=30).stdout
    if not image.startswith(b'\x89PNG\r\n\x1a\n') or struct.unpack('>IIBB', image[16:26]) != (width, height, 8, 2):
        raise ValueError('Expected opaque RGB PNG at the requested resolution')
    return image


def build_store(files, origin):
    # Start from a closed file list, never pick up stale dev/test files in dist.
    payload = {path.as_posix(): (ROOT / 'dist/roku' / path).read_bytes()
               for path in files if path.name != 'subscription-qr.png'}
    payload['config.json'] = json.dumps({'origin': origin, 'store': True}).encode()
    scene = 'components/SevenScene.xml'
    xml = ET.fromstring(payload[scene])
    contact = xml.find("./children/Group[@id='subscriptionContact']")
    if contact is None:
        raise ValueError('Review the sign-in screen before exporting a store build')
    for node in list(contact):
        contact.remove(node)
    payload[scene] = ET.tostring(xml, encoding='utf-8', xml_declaration=True)
    manifest = dict(line.split('=', 1) for line in payload['manifest'].decode().splitlines() if line)
    manifest.update(major_version='0', minor_version='5', build_version='4',
                    rsg_version='1.3', supports_input_launch='1', splash_color='#0C0B17',
                    sg_component_libs_required='roku_analytics')
    for key, (filename, width, height) in ART.items():
        name = 'images/' + filename
        manifest[key] = 'pkg:/' + name
        payload[name] = artwork(width, height, key.startswith('splash_'))
    payload['manifest'] = ''.join(f'{key}={val}\n' for key, val in manifest.items()).encode()
    package = io.BytesIO()
    with ZipFile(package, 'w', ZIP_DEFLATED) as archive:
        for name, content in sorted(payload.items()):
            archive.writestr(name, content)
    if package.tell() > 4_000_000:
        raise ValueError('Roku package exceeds size budget')
    (ROOT / 'dist/seven-tv-roku-store-test.zip').write_bytes(package.getvalue())
    (ROOT / 'dist/Seven-TV-540x405.png').write_bytes(payload['images/icon-fhd.png'])
