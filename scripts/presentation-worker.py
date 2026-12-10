#!/usr/bin/python3
"""Root coordinator; parsers run under a separate, resource-limited identity."""
import json
import os
import pwd
import re
import shutil
import stat
import subprocess
import time
from pathlib import Path

BASE = Path('/var/lib/vsta-render')
APP = Path('/srv/vsta/storage/presentations')
RENDERER = Path('/srv-render/render-presentation.py')
RENDER_UID = pwd.getpwnam('vsta-render').pw_uid
RENDER_GID = pwd.getpwnam('vsta-render').pw_gid
APP_GID = pwd.getpwnam('vsta').pw_gid

def cli(*args):
    return subprocess.check_output(['/usr/bin/setpriv', '--reuid=vsta', '--regid=vsta', '--init-groups', '--no-new-privs', '/usr/bin/php', '/srv/vsta/scripts/presentation-jobs.php', *args], timeout=30)

def copy_regular(source, target, limit, owner, group, directory_fd=None):
    fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory_fd)
    with os.fdopen(fd, 'rb') as reader:
        info = os.fstat(reader.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > limit:
            raise ValueError('Invalid input')
        with open(target, 'xb') as writer:
            remaining = limit + 1
            while remaining:
                data = reader.read(min(65536, remaining))
                if not data:
                    break
                writer.write(data)
                remaining -= len(data)
            if remaining == 0:
                raise ValueError('File size exceeded')
    os.chown(target, owner, group)
    os.chmod(target, 0o640)

def process(job):
    ident, fmt = job['id'], job['format']
    if not re.fullmatch('[a-f0-9]{32}', ident):
        raise ValueError('Invalid job')
    if fmt != 'pdf':
        cli('fail', ident)
        return
    work, result = BASE / 'jobs' / ident, BASE / 'results' / ident
    mounted = False
    try:
        work.mkdir(mode=0o755)
        # The coordinator service has UMask=0077; only this root-owned parent
        # must be traversable by the separate renderer identity.
        os.chmod(work, 0o755)
        source = work / ('source.' + fmt)
        # Parent is checked too; the renderer never gains access to APP or its DB.
        parent_fd = os.open(APP, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            source_fd = os.open(ident, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent_fd)
            try:
                copy_regular(source.name, source, 41943040, 0, RENDER_GID, source_fd)
            finally:
                os.close(source_fd)
        finally:
            os.close(parent_fd)
        output = work / 'output'
        output.mkdir(mode=0o700)
        # A small disposable filesystem bounds TOTAL disk writes, including parser temp files.
        backing = work / 'render.ext4'
        with open(backing, 'xb') as f:
            f.truncate(201326592)
        subprocess.run(['/usr/sbin/mkfs.ext4', '-q', '-F', str(backing)], check=True, timeout=15)
        subprocess.run(['/usr/bin/mount', '-o', 'loop,nosuid,nodev,noexec', str(backing), str(output)], check=True, timeout=10)
        mounted = True
        os.chown(output, RENDER_UID, RENDER_GID)
        os.chmod(output, 0o700)
        properties = [
            'PrivateNetwork=yes', 'PrivateTmp=yes', 'ProtectSystem=strict', 'ProtectHome=yes',
            'NoNewPrivileges=yes', 'PrivateDevices=yes', 'ProtectKernelTunables=yes',
            'ProtectKernelModules=yes', 'ProtectControlGroups=yes', 'RestrictSUIDSGID=yes',
            'ProtectProc=invisible',
            'RestrictNamespaces=yes', 'LockPersonality=yes', 'CapabilityBoundingSet=',
            'UMask=0077', 'MemoryMax=512M', 'MemoryHigh=384M', 'MemorySwapMax=256M',
            'CPUQuota=80%', 'TasksMax=64', 'RuntimeMaxSec=180', 'TimeoutStopSec=5',
            'LimitFSIZE=33554432', 'TemporaryFileSystem=/tmp:size=128M',
            'InaccessiblePaths=/srv /root /home /var/backups /etc/letsencrypt /run/php /run/dbus /run/systemd /var/lib/vsta-render/results',
            'ReadWritePaths=' + str(output),
        ]
        args = ['/usr/bin/systemd-run', '--quiet', '--wait', '--collect', '--unit=vsta-render-' + ident, '--uid=vsta-render']
        for prop in properties:
            args += ['--property=' + prop]
        args += ['/usr/bin/python3', str(RENDERER), str(source), str(output)]
        subprocess.run(args, check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=195)
        # RuntimeMaxSec has killed the renderer's entire cgroup before these reads.
        fd = os.open(output / 'pages.txt', os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, 'rb') as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                raise ValueError('Invalid result')
            pages = int(f.read(8))
        if not 1 <= pages <= 60:
            raise ValueError('Invalid page count')
        result.mkdir(mode=0o750)
        os.chown(result, 0, APP_GID)
        os.chmod(result, 0o750)
        for page in range(1, pages + 1):
            copy_regular(output / f'{page}.jpg', result / f'{page}.jpg', 16777216, 0, APP_GID)
        cli('finish', ident, str(pages))
    except Exception:
        cli('fail', ident)
    finally:
        if mounted:
            subprocess.run(['/usr/bin/umount', str(work / 'output')], check=True, timeout=10)
        # Linux rmtree uses fd-relative operations and does not follow symlinks.
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(result, ignore_errors=True)

if __name__ == '__main__':
    if os.geteuid() != 0:
        raise SystemExit('Coordinator requires root')
    # Recover a crashed coordinator without leaving active mounts or orphaned parsers.
    for work in (BASE / 'jobs').iterdir():
        if re.fullmatch('[a-f0-9]{32}', work.name) and work.is_dir() and not work.is_symlink():
            subprocess.run(['/usr/bin/systemctl', 'stop', 'vsta-render-' + work.name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if os.path.ismount(work / 'output'):
                subprocess.run(['/usr/bin/umount', str(work / 'output')], check=True, timeout=10)
            cli('fail', work.name)
            shutil.rmtree(work)
    for result in (BASE / 'results').iterdir():
        if re.fullmatch('[a-f0-9]{32}', result.name):
            shutil.rmtree(result)
    while True:
        try:
            cli('prune')
            job = json.loads(cli('claim'))
            if job:
                process(job)
            else:
                time.sleep(3)
        except Exception:
            print('Presentation worker: operation failed; retrying', flush=True)
            time.sleep(10)
