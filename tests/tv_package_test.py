import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from xml.etree import ElementTree as ET

spec = importlib.util.spec_from_file_location('prepare_tv', Path(__file__).resolve().parents[1]/'scripts'/'prepare_tv.py')
tv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tv)

class PackageTest(unittest.TestCase):
    def test_origin_validation(self):
        self.assertEqual(tv.canonical_origin(''), '')
        self.assertEqual(tv.canonical_origin('https://tv.example.test'), 'https://tv.example.test')
        for invalid in ('http://tv.example.test', 'https://tv.example.test/', 'https://tv.example.test:443',
                        'https://tv.example.test?x=1', 'https://u@tv.example.test', 'https://tv..example.test'):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                tv.canonical_origin(invalid)

    def test_hosted_packages(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            origin = 'https://tv.example.test'
            lg = tv.prepare(root, 'webos', origin)
            samsung = tv.prepare(root, 'tizen', origin)
            for dest in (lg, samsung):
                self.assertIn(origin+'/acesso.html', (dest/'launch.js').read_text(encoding='utf-8'))
                self.assertFalse((dest/'catalog.js').exists())
                self.assertTrue((dest/'icon.png').exists())
                self.assertTrue((dest/'error-network.jpg').read_bytes().startswith(b'\xff\xd8\xff'))
                self.assertIn('new Image()', (dest/'launch.js').read_text(encoding='utf-8'))
            manifest = json.loads((lg/'appinfo.json').read_text(encoding='utf-8'))
            self.assertEqual(manifest['main'], 'index.html')
            self.assertTrue(manifest['disableBackHistoryAPI'])
            config = ET.parse(samsung/'config.xml').getroot()
            self.assertEqual(config.find('{http://www.w3.org/ns/widgets}access').attrib['origin'], origin)
            self.assertEqual(config.find('{http://tizen.org/ns/widgets}privilege').attrib['name'], 'http://tizen.org/privilege/internet')

    def test_no_origin_shows_configuration_message(self):
        with tempfile.TemporaryDirectory() as directory:
            dest = tv.prepare(Path(directory), 'webos', '')
            self.assertIn('não configurado', (dest/'index.html').read_text(encoding='utf-8'))
            self.assertEqual((dest/'launch.js').read_text(encoding='utf-8'), '')

if __name__ == '__main__':
    unittest.main()
