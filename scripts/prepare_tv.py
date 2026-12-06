from pathlib import Path
import shutil, struct, zlib
root = Path(__file__).resolve().parents[1]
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
for platform in ('webos','tizen'):
    dest=root/'dist'/platform
    shutil.copytree(root/'apps/web',dest,dirs_exist_ok=True)
    shutil.copytree(root/'platforms'/platform,dest,dirs_exist_ok=True)
    png_icon(dest/'icon.png')
    print(dest)
