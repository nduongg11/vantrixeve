"""Update browser references after changing assets. Run from the project root."""
from pathlib import Path
import hashlib,re
for file in ('assets/js/25-peakzone-community.js','index.html'):
 p=Path(file)
 def version(m):
  target=Path(m[1][1:])
  digest=hashlib.sha256(target.read_bytes()).hexdigest()[:12]
  query=re.sub('&hash=[0-9a-f]+','',m[2])
  return m[1]+query+'&hash='+digest
 s=p.read_text()
 text=re.sub(r"""(/assets/(?:js|css)/[\w.-]+\.(?:js|css))(\?v=[^'"\s<>]+)""",version,s)
 if text!=s:p.write_text(text)
