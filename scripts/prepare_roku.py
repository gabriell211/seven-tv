from pathlib import Path
import json, os, shutil, zipfile, re, struct, zlib
from prepare_tv import canonical_origin

root = Path(__file__).resolve().parents[1]
origin = canonical_origin(os.environ.get('SEVEN_TV_SITE_URL', ''))
dest = root/'dist'/'roku'
if not origin:
    raise ValueError('Set SEVEN_TV_SITE_URL to the HTTPS origin for the Roku package')
source = root/'platforms'/'roku'
files = [Path('manifest'), Path('config.json'), Path('icon.png'), Path('subscription-qr.png'), Path('loader.png'), Path('hero-shade.png'), Path('card-shade.png')]
files.extend(p.relative_to(source) for p in sorted((source/'ui').glob('*.png')))
files.extend(Path('images') / ('error-' + name + '.jpg') for name in ('network', 'channel', 'movie', 'episode'))
for folder in ('components', 'source'):
    for item in sorted((source/folder).iterdir()):
        if item.is_file() and item.suffix in ('.brs', '.xml'):
            files.append(item.relative_to(source))
for path in files:
    if path.name not in ('config.json', 'subscription-qr.png'):
        (dest/path).parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(source/path, dest/path)
(dest/'config.json').write_text(json.dumps({'origin': origin}), encoding='utf-8')
# Rasterize the locally generated subscription QR without external dependencies.
svg = (root/'apps'/'web'/'subscription-qr.svg').read_text(encoding='utf-8')
size = int(re.search(r'viewBox="0 0 (\d+) \d+"', svg).group(1))
black = {(int(x), int(y)) for x, y in re.findall(r'M(\d+) (\d+)h1v1h-1z', svg)}
if not black or any(x >= size or y >= size for x, y in black):
    raise ValueError('Invalid subscription QR matrix')
scale = 6
width = size * scale
pixels = b''.join(b'\0' + bytes(0 if (x//scale,y//scale) in black else 255 for x in range(width)) for y in range(width))
def chunk(name, data):
    return struct.pack('!I',len(data))+name+data+struct.pack('!I',zlib.crc32(name+data)&0xffffffff)
(dest/'subscription-qr.png').write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!2I5B',width,width,8,0,0,0,0))+chunk(b'IDAT',zlib.compress(pixels))+chunk(b'IEND',b''))
with zipfile.ZipFile(root/'dist'/'seven-tv-roku.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
    for path in files:
        archive.write(dest/path, path)

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--store', action='store_true', help='also build the unsigned store test ZIP with Inkscape')
    if parser.parse_args().store:
        from roku_store import build_store
        build_store(files, origin)
