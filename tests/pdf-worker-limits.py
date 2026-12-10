"""Root-only Linux integration test; private disposable DB, no production data writes.

Usage: python3 tests/pdf-worker-limits.py /path/to/candidate-release
Uses the production systemd parser sandbox with random, isolated job IDs.
"""
import importlib.util
import json
import os
import pathlib
import pwd
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import re

assert os.geteuid() == 0
candidate = pathlib.Path(sys.argv[1]).resolve()
assert (candidate / 'scripts/presentation-worker.py').is_file()
os.umask(0o077)
area = pathlib.Path(tempfile.mkdtemp(prefix='vsta-pdf-check-', dir='/var/lib/vsta-render'))
uid, gid = pwd.getpwnam('vsta').pw_uid, pwd.getpwnam('vsta').pw_gid
os.chmod(area, 0o755)

def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value

try:
    # Copy only code, never production configuration/storage.
    for folder in ('app', 'scripts'):
        shutil.copytree(pathlib.Path('/srv/vsta') / folder, area / folder)
        for path in (candidate / folder).glob('*'):
            if path.is_file():
                shutil.copyfile(path, area / folder / path.name)
        for path in (area / folder).rglob('*'):
            path.chmod(0o755 if path.is_dir() else 0o644)
        (area / folder).chmod(0o755)
    config = area / 'config.php'
    config.write_text('<?php return [];')
    config.chmod(0o644)
    storage = area / 'storage'
    storage.mkdir(mode=0o700)
    os.chown(storage, uid, gid)
    env = {**os.environ, 'VSTA_STORAGE': str(storage), 'VSTA_DSN': 'sqlite:' + str(storage / 'vsta.sqlite'),
           'VSTA_CONFIG_FILE': str(config), 'VSTA_PUBLIC_ORIGIN': '', 'CHECK_ROOT': str(area)}
    prefix = ['/usr/bin/setpriv', '--reuid=vsta', '--regid=vsta', '--init-groups', '--no-new-privs', '/usr/bin/php']

    def php(code, body=None):
        return subprocess.check_output(prefix + ['-r', "require getenv('CHECK_ROOT').'/app/bootstrap.php';" + code],
                                       env=env, input=json.dumps(body).encode() if body else None, timeout=30)

    def cli(*args):
        return subprocess.check_output(prefix + [str(area / 'scripts/presentation-jobs.php'), *args], env=env, timeout=30)

    fixtures = module('fixtures', pathlib.Path(__file__).parent / 'render-fixtures.py')
    worker = module('worker', area / 'scripts/presentation-worker.py')
    worker.APP = storage / 'presentations'
    worker.cli = cli
    worker.RENDERER = area / 'scripts/render-presentation.py'
    php('echo "isolated DB initialized\n";')
    worker.APP.mkdir(mode=0o700)
    os.chown(worker.APP, uid, gid)
    for kind,pages,size,expected in [('small',2,None,'ready'),('40m-60pages',60,41943040,'ready'),('40m-plus-one',2,41943041,'error'),('61pages',61,None,'error'),('renamed-pptx',2,None,'error'),('broken',2,None,'error'),('pptx',2,None,'error')]:
        ident, user = secrets.token_hex(16), secrets.token_hex(16)
        fmt = 'pptx' if kind == 'pptx' else 'pdf'
        source = worker.APP / ident
        source.mkdir(mode=0o700)
        os.chown(source, uid, gid)
        file = source / ('source.' + fmt)
        if kind in ('pptx','renamed-pptx'):
            fixtures.pptx(file)
        elif kind == 'broken':
            file.write_bytes(b'%PDF-1.4\nbroken')
        else:
            fixtures.pdf(file,pages)
        if size:
            data=file.read_bytes()
            xref=int(re.search(rb'startxref\n(\d+)\n',data)[1])
            padding=size-len(data)
            while True:
                tail=re.sub(rb'startxref\n\d+\n',b'startxref\n'+str(xref+padding).encode()+b'\n',data[xref:])
                actual=xref+padding+len(tail)
                if actual==size:break
                padding+=size-actual
            file.write_bytes(data[:xref]+b' '*padding+tail)
            assert file.stat().st_size==size
        os.chown(file, uid, gid)
        size = file.stat().st_size
        php("""$x=json_decode(stream_get_contents(STDIN),true);
query('INSERT INTO users (id,name,name_key,password_hash,words,bingo,marked) VALUES (?,?,?,?,?,?,?)',[$x['user'],$x['user'],$x['user'],'unused-test-hash','[]','[]','[]']);
query('INSERT INTO presentation_profiles (user_id,is_presenter,title,description,upload_id) VALUES (?,1,?,?,?)',[$x['user'],'Synthetic conversion','No live data',$x['id']]);
query('INSERT INTO presentation_uploads (id,user_id,format,status,bytes,error,created_at) VALUES (?,?,?,?,?,?,?)',[$x['id'],$x['user'],$x['format'],'queued',$x['size'],'',time()]);""",
            {'user': user, 'id': ident, 'format': fmt, 'size': size})
        job = json.loads(cli('claim'))
        assert job['id'] == ident
        worker.process(job)
        with sqlite3.connect(storage / 'vsta.sqlite') as db:
            result = db.execute('select format,status,pages,bytes from presentation_uploads where id=?', (ident,)).fetchone()
        if expected == 'error':
            assert result[1] == 'error', (kind,result)
            assert not (source / '1.jpg').exists()
            print('PASS rejected '+kind+'; no ready presentation/slide created', flush=True)
            continue
        assert result[:3] == ('pdf', 'ready', pages), (kind,result)
        assert (source / 'source.pdf').stat().st_size == size
        names=['source.pdf']+[f'{page}.jpg' for page in range(1,pages+1)]
        assert result[3] == sum((source / name).stat().st_size for name in names)
        for page in range(1,pages+1):
            assert (source / f'{page}.jpg').read_bytes().startswith(b'\xff\xd8\xff')
        print('PASS '+kind+': real PDF sandbox, '+str(pages)+' slides, correct storage accounting', flush=True)
    print('PASS isolated worker integration; production database untouched', flush=True)
finally:
    # Fixed mkdtemp child, never a derived user path or production storage.
    assert area.parent == pathlib.Path('/var/lib/vsta-render') and area.name.startswith('vsta-pdf-check-')
    shutil.rmtree(area)
