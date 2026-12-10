import os
import socket
import sys
from pathlib import Path

assert os.geteuid() != 0
for path in ['/srv/vsta/config.local.php','/root','/var/backups','/etc/letsencrypt','/proc/1/root/srv/vsta/config.local.php']:
    try:
        with open(path,'rb') as f:f.read(1)
    except (PermissionError,FileNotFoundError,IsADirectoryError):pass
    else:raise AssertionError('Readable private path')
try:
    Path('/usr/vsta-sandbox-write-test').write_text('test')
except OSError:pass
else:raise AssertionError('Writable system')
sock=socket.socket();sock.settimeout(1)
try:sock.connect(('1.1.1.1',443))
except OSError:pass
else:raise AssertionError('Network reachable')
finally:sock.close()
capacity=os.statvfs(sys.argv[1]);assert capacity.f_frsize*capacity.f_blocks<=201326592
print('PASS sandbox: isolated identity, private paths blocked, system read-only, no network, bounded filesystem',flush=True)
