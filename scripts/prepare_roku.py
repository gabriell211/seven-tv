from pathlib import Path
import json, os, shutil, zipfile
from prepare_tv import canonical_origin

root = Path(__file__).resolve().parents[1]
origin = canonical_origin(os.environ.get('SEVEN_TV_SITE_URL', ''))
dest = root/'dist'/'roku'
shutil.copytree(root/'platforms'/'roku', dest, dirs_exist_ok=True)
(dest/'config.json').write_text(json.dumps({'origin': origin}), encoding='utf-8')
with zipfile.ZipFile(root/'dist'/'seven-tv-roku.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
    for item in sorted(dest.rglob('*')):
        if item.is_file():
            archive.write(item, item.relative_to(dest))
