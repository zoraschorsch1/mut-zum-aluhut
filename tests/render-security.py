"""Run the current PDF-only size/page/security regression harness on Linux."""
from pathlib import Path
import subprocess
import sys
root=Path(__file__).resolve().parent.parent
subprocess.run([sys.executable,str(root/'tests/pdf-worker-limits.py'),str(root)],check=True)
