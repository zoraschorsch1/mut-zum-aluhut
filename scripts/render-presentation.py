#!/usr/bin/python3
"""Unprivileged document parser. MUST run inside the systemd sandbox, never as root."""
import os
import re
import subprocess
import sys
from pathlib import Path

def run(args, timeout=100):
    return subprocess.run(args, check=True, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          timeout=timeout, env={**os.environ, 'HOME': str(Path.cwd()), 'LC_ALL': 'C'}).stdout

def main(source, output):
    if os.geteuid() == 0:
        raise ValueError('Renderer must not be root')
    source, output = Path(source), Path(output)
    os.chdir(output)
    if source.suffix.lower() != '.pdf' or not 5 <= source.stat().st_size <= 41943040:
        raise ValueError('PDF type or size')
    with source.open('rb') as document:
        if document.read(5) != b'%PDF-':
            raise ValueError('PDF signature')
    info = run(['/usr/bin/pdfinfo', str(source)], 20).decode('utf8', 'replace')
    count = re.search(r'^Pages:\s+(\d+)', info, re.M)
    if not count or not 1 <= int(count[1]) <= 60 or re.search(r'^Encrypted:\s+yes', info, re.M):
        raise ValueError('Page count or encrypted PDF')
    pages = int(count[1])
    # Render one page at a time; output is bounded even for malicious documents.
    total = 0
    for page in range(1, pages + 1):
        run(['/usr/bin/pdftoppm', '-f', str(page), '-l', str(page), '-singlefile', '-scale-to', '1600', '-jpeg', '-jpegopt', 'quality=82', str(source), str(output / str(page))], 25)
        total += (output / f'{page}.jpg').stat().st_size
        if total > 104857600:
            raise ValueError('Output size')
    (output / 'pages.txt').write_text(str(pages))

if __name__ == '__main__':
    try:
        main(sys.argv[1], sys.argv[2])
    except Exception:
        # Do not expose document contents, filenames, parser diagnostics or arguments.
        sys.exit(1)
