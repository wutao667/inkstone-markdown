import json
import sys
from pypdf import PdfReader

reader = PdfReader(sys.argv[1])
text = '\n'.join(page.extract_text() or '' for page in reader.pages)
for index in range(1, 25):
    assert f'SECTION-{index:02}' in text, f'missing section {index}'
for index in range(1, 101):
    assert f'CODE-{index}' in text, f'missing code {index}'
assert 'TABLE-LAST' in text
assert 'PRINT-LAST-XYZ' in text
assert len(reader.pages) >= 3
assert reader.metadata.title.startswith('Markdown')
print(json.dumps(dict(passed=True, pages=len(reader.pages), sections=24, codeLines=100, finalMarkerPresent=True)))
