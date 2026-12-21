from pathlib import Path
import html, json, os, re, shutil, struct, zlib
from urllib.parse import urlsplit

root = Path(__file__).resolve().parents[1]

def canonical_origin(value):
    if not value:
        return ''
    parsed = urlsplit(value)
    host = parsed.hostname or ''
    if (not re.fullmatch(r'[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?', host)
            or '..' in host or value != 'https://' + host
            or not all(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]*[a-z0-9])?', part) for part in host.split('.'))):
        raise ValueError('SEVEN_TV_SITE_URL must be a canonical HTTPS origin')
    return value

def png_icon(path):
    size = 128
    rows = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            mark = (22 <= y <= 43 and 29 <= x <= 103) or (42 < y <= 108 and abs(x - (91 - (y-42)*0.66)) < 12)
            row.extend((170, 67, 247, 255) if mark else (17, 13, 26, 255))
        rows.append(b'\0'+row)
    def chunk(name,data):
        return struct.pack('!I',len(data))+name+data+struct.pack('!I',zlib.crc32(name+data)&0xffffffff)
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!2I5B',size,size,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows)))+chunk(b'IEND',b''))

def prepare(destination, platform, origin):
    dest = destination / platform
    dest.mkdir(parents=True, exist_ok=True)
    # Explicit output files only; do not copy the old demo or local API pages.
    shutil.copytree(root/'platforms'/platform, dest, dirs_exist_ok=True)
    png_icon(dest/'icon.png')
    shutil.copyfile(root/'apps'/'web'/'error-network.jpg', dest/'error-network.jpg')
    target = origin + '/acesso.html' if origin else ''
    message = 'Abrindo Seven TV...' if target else 'Endereço oficial ainda não configurado nesta versão.'
    dest.joinpath('index.html').write_text(
        '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>Seven TV</title></head><body style="background:#15101e;color:white;font:24px sans-serif">'
        '<h1>Seven TV</h1><p>' + html.escape(message) + '</p>'
        '<img id="offline-art" src="error-network.jpg" alt="Rede indisponível" '
        'style="display:none;width:100%;max-height:75vh;object-fit:contain">'
        '<button id="retry" style="display:none;font:inherit">Tentar novamente</button>'
        + ('<a href="' + html.escape(target, quote=True) + '">Abrir Seven TV</a><script src="launch.js"></script>' if target else '')
        + '</body></html>', encoding='utf-8')
    dest.joinpath('launch.js').write_text(
        ('(function(){var target=' + json.dumps(target) + ',origin=' + json.dumps(origin) + ';'
         'var art=document.getElementById("offline-art"),retry=document.getElementById("retry"),timer;'
         'function probe(){art.style.display="none";retry.style.display="none";'
         'var image=new Image(),finished=false;'
         'function fail(){if(finished)return;finished=true;clearTimeout(timer);'
         'document.querySelector("h1").style.display="none";'
         'document.querySelector("p").style.display="none";'
         'art.style.display="block";retry.style.display="inline-block"}'
         'image.onload=function(){if(finished)return;finished=true;clearTimeout(timer);location.replace(target)};'
         'image.onerror=fail;timer=setTimeout(fail,10000);'
         'image.src=origin+"/seven-logo.svg?check="+Date.now()}'
         'retry.onclick=probe;probe()})()\n') if target else '', encoding='utf-8')
    if platform == 'tizen':
        config = dest.joinpath('config.xml')
        text = config.read_text(encoding='utf-8')
        text = text.replace('<access origin="https://interactive-examples.mdn.mozilla.net" subdomains="false"/>', '')
        if origin:
            text = text.replace('</widget>', '<access origin="' + origin + '" subdomains="false"/>'
                '<tizen:privilege name="http://tizen.org/privilege/internet"/></widget>')
        config.write_text(text, encoding='utf-8')
    return dest

if __name__ == '__main__':
    origin = canonical_origin(os.environ.get('SEVEN_TV_SITE_URL', ''))
    for platform in ('webos','tizen'):
        print(prepare(root/'dist', platform, origin))
