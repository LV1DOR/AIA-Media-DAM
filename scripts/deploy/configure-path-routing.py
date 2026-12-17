"""Apply same-origin public routing using the shared Media frontend routes."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time


def run(arguments, **kwargs):
    return subprocess.run(arguments, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          check=True, timeout=180, **kwargs)


def replace(target, data):
    pending = target.with_name(target.name + '.routing-pending')
    with pending.open('xb') as output:
        output.write(data)
    pending.chmod(0o600)
    os.replace(pending, target)


def main():
    if '--apply' not in sys.argv:
        raise SystemExit('NAS operator --apply mode required')
    stream = sys.stdin.buffer
    line = stream.readline()
    if line != b'AIA_PRIVATE_INPUT_V1\n':
        line = stream.readline()
    if line != b'AIA_PRIVATE_INPUT_V1\n':
        raise SystemExit('Private framing failed')
    request = json.load(stream)
    root = Path('/volume1/docker/aia-media-ecosystem')
    private = root / '.private'
    release = (root / 'current').resolve()
    if release.name != request['release'] or not re.fullmatch(r'lan-\d{8}-[a-f0-9]{8}', release.name):
        raise SystemExit('Live release differs from the verified candidate')
    if (release / 'source.sha256').read_text().strip() != request['sha256']:
        raise SystemExit('Source receipt differs')
    os.umask(0o077)
    lock = (private / 'backup.lock').open('a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    checkpoint = private / ('path-routing-' + time.strftime('%Y%m%dT%H%M%SZ', time.gmtime()))
    checkpoint.mkdir(mode=0o700)
    environment = private / 'compose.env'
    overlay = private / 'ingress.override.yaml'
    old_env, old_overlay = environment.read_bytes(), overlay.read_bytes()
    settings = dict(line.split('=', 1) for line in old_env.decode().splitlines() if '=' in line)
    (checkpoint / 'compose.env').write_bytes(old_env)
    (checkpoint / 'ingress.override.yaml').write_bytes(old_overlay)
    old_proxy = Path(settings['AIA_CADDY_CONFIG']).read_text()
    rows = json.loads(run(['docker', 'inspect', 'aia-media-api', 'aia-media-gateway',
                          'resourcespace', 'resourcespace-db', 'aia-media-gokapi']).stdout)
    api, gateway = rows[:2]
    registry = Path(next(m['Source'] for m in api['Mounts'] if m['Destination'] == '/data')) / 'registry.sqlite'
    db = sqlite3.connect('file:' + str(registry) + '?mode=ro', uri=True)
    if db.execute("SELECT count(*) FROM transfers WHERE state='draft'").fetchone()[0] or db.execute('SELECT count(*) FROM files WHERE finalizing=1').fetchone()[0]:
        raise SystemExit('An upload is in progress')
    preserved = {name: db.execute('SELECT * FROM ' + name + ' ORDER BY rowid').fetchall()
                 for name in ['users', 'invitations', 'profile_photos', 'background_photos']}
    key_digest = hashlib.sha256((private / 'app.env').read_bytes()).hexdigest()
    encrypted = checkpoint / 'configuration-registry.tar.cms'
    with tempfile.TemporaryDirectory(prefix='path-routing-backup-', dir=private) as temporary:
        stage = Path(temporary)
        destination = sqlite3.connect(stage / 'registry.sqlite')
        db.backup(destination)
        assert destination.execute('PRAGMA quick_check').fetchone()[0] == 'ok'
        destination.close()
        for source, name in [(environment, 'compose.env'), (overlay, 'ingress.override.yaml'),
                             (private / 'app.env', 'app.env'),
                             (Path(settings['AIA_CADDY_CONFIG']), 'Caddyfile'),
                             (Path(settings['AIA_COMPAT_CONFIG']), 'compat.caddy'),
                             (Path(settings['AIA_TLS_CONFIG']), 'tls.caddy')]:
            shutil.copy2(source, stage / name)
        for mount in gateway['Mounts']:
            if mount['Destination'] in ['/data', '/config', '/certs']:
                shutil.copytree(mount['Source'], stage / mount['Destination'][1:],
                    ignore=lambda directory, names: [n for n in names if (Path(directory) / n).is_socket()])
        with encrypted.open('xb') as output:
            archive = subprocess.Popen(['tar', '-C', temporary, '-cf', '-', '.'], stdout=subprocess.PIPE)
            subprocess.run(['openssl', 'cms', '-encrypt', '-binary', '-aes-256-gcm', '-stream',
                            '-outform', 'DER', '-recip', str(private / 'recovery-recipient.pem')],
                           stdin=archive.stdout, stdout=output, stderr=subprocess.PIPE, check=True, timeout=60)
            archive.stdout.close()
            assert archive.wait(timeout=10) == 0
    public_start = old_proxy.index('https://95.93.2.254:8443 {')
    new_proxy = old_proxy[:public_start] + (release / 'infra/proxy/external-ip.Caddyfile').read_text()
    proxy_file = checkpoint / 'Caddyfile'
    proxy_file.write_text(new_proxy)
    settings['AIA_CADDY_CONFIG'] = str(proxy_file)
    new_env = ''.join(name + '=' + value + '\n' for name, value in settings.items()).encode()
    new_overlay = re.sub(r'(?m)^(\s*AIA_EXTERNAL_MEDIA_ORIGIN:)\s*.*$',
                         r'\1 https://95.93.2.254:8443', old_overlay.decode()).encode()
    if new_overlay == old_overlay:
        raise SystemExit('Expected the previous external Media origin')
    (checkpoint / 'candidate.env').write_bytes(new_env)
    (checkpoint / 'candidate.override.yaml').write_bytes(new_overlay)

    def compose(env_file, overlay_file, *arguments):
        return run(['docker', 'compose', '--env-file', str(env_file),
                    '-f', str(release / 'infra/compose/compose.yaml'),
                    '-f', str(overlay_file), *arguments])

    effective = json.loads(compose(checkpoint / 'candidate.env', checkpoint / 'candidate.override.yaml', 'config', '--format', 'json').stdout)
    assert all(not service.get('ports') for name, service in effective['services'].items() if name != 'gateway')
    assert {(p['host_ip'], int(p['published'])) for p in effective['services']['gateway']['ports']} == {('192.168.250.80', 8443), ('192.168.250.80', 8444)}
    run(['docker', 'run', '--rm', '--network', 'none', '-e', 'AIA_MEDIA_HOST=media.aia.test',
         '-e', 'AIA_TRANSFER_HOST=transfer.aia.test', '-v', str(proxy_file) + ':/etc/caddy/Caddyfile:ro',
         '-v', settings['AIA_COMPAT_CONFIG'] + ':/etc/caddy/compat.caddy:ro',
         '-v', settings['AIA_TLS_CONFIG'] + ':/etc/caddy/tls.caddy:ro',
         '-v', settings['AIA_TLS_DIRECTORY'] + ':/certs:ro', gateway['Config']['Image'],
         'caddy', 'validate', '--config', '/etc/caddy/Caddyfile'])
    try:
        replace(environment, new_env)
        replace(overlay, new_overlay)
        compose(environment, overlay, 'up', '-d', '--no-deps', '--no-build', 'api', 'gateway')
        for attempt in range(60):
            live = json.loads(run(['docker', 'inspect', 'aia-media-api', 'aia-media-gateway']).stdout)
            if live[0]['State'].get('Health', {}).get('Status') == 'healthy' and live[1]['State']['Running']:
                break
            time.sleep(2)
        else:
            raise RuntimeError('Application health deadline exceeded')
        assert live[1]['HostConfig']['PortBindings'] == gateway['HostConfig']['PortBindings']
        assert all(db.execute('SELECT * FROM ' + table + ' ORDER BY rowid').fetchall() == data for table, data in preserved.items())
        assert hashlib.sha256((private / 'app.env').read_bytes()).hexdigest() == key_digest
        before = {c['Name']: (c['Id'], c['State']['StartedAt']) for c in rows[2:]}
        after = json.loads(run(['docker', 'inspect', 'resourcespace', 'resourcespace-db', 'aia-media-gokapi']).stdout)
        assert all((c['Id'], c['State']['StartedAt']) == before[c['Name']] for c in after)
        report = {'deployed': True, 'release': release.name, 'checkpoint': str(checkpoint),
                  'encryptedBackupSha256': hashlib.sha256(encrypted.read_bytes()).hexdigest(),
                  'proxySha256': hashlib.sha256(proxy_file.read_bytes()).hexdigest(),
                  'mediaUrl': 'https://95.93.2.254:8443',
                  'transferUrl': 'https://95.93.2.254:8443/transfer',
                  'recipientPrefix': 'https://95.93.2.254:8443/t/',
                  'accountsPreserved': len(preserved['users']), 'applicationSecretsUnchanged': True,
                  'sourceEnginesUnchanged': True, 'hostPortBindingsUnchanged': True}
        (checkpoint / 'receipt.json').write_text(json.dumps(report, indent=2) + '\n')
        print(json.dumps(report))
    except BaseException:
        replace(environment, old_env)
        replace(overlay, old_overlay)
        compose(environment, overlay, 'up', '-d', '--no-deps', '--no-build', 'api', 'gateway')
        raise
    finally:
        db.close()


if __name__ == '__main__':
    main()
