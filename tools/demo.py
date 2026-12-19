"""Export the packaged dashboard as a standalone, network-free demo with bundled font."""
import base64
import re
import sys
from pathlib import Path

assets = Path(__file__).resolve().parents[1] / 'app/src/main/assets'
html = (assets/'index.html').read_text('utf-8')
css = (assets/'app.css').read_text('utf-8')
font = base64.b64encode((assets/'Manrope.ttf').read_bytes()).decode()
css = css.replace('Manrope.ttf','data:font/ttf;base64,'+font)
license_text = (assets/'Manrope-OFL.txt').read_text('utf-8')
html = re.sub(r'<link rel="stylesheet"[^>]*>', lambda _: '<style>'+css+'</style>', html)
sources = re.findall(r'<script defer src="([\w.-]+)"></script>', html)
assert len(sources) == 5
html = re.sub(r'<script defer[^>]*></script>', '', html)
scripts = [(assets/f).read_text('utf-8') for f in sources]
assert all('</script' not in s.lower() for s in scripts)
html = html.replace('</body>', '<script>\n'+'\n'.join(scripts)+'\n</script>\n</body>')
html = html.replace('<head>', '''<head>
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'">''')
# Standalone demo never asks for credentials, including if opened by another app.
html = html.replace('!!window.Native', 'false')
html = html.replace('</html>', '<!--\n'+license_text.replace('--','—')+'\n-->\n</html>')
target = Path(sys.argv[1]) if len(sys.argv)>1 else Path('TokenScope-demo.html')
target.write_text(html, encoding='utf-8')
print('Wrote', target)
