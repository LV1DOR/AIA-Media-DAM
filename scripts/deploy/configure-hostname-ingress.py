"""Install NAS-only hostname ingress with an encrypted checkpoint and config rollback.

Run on the NAS over the existing framed operator channel after candidate image
promotion. This retains the two existing IP origins during the hostname pilot.
"""
import fcntl
import hashlib
import ipaddress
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


def run(args, **kwargs):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, **kwargs)


def atomic_write(target, data):
    temporary = target.with_name(target.name + '.pending')
    with temporary.open('xb') as output:
        output.write(data)
    temporary.chmod(0o600)
    os.replace(temporary, target)


def main():
    if '--apply' not in sys.argv:
        raise SystemExit('Use --apply on the NAS through the operator channel')
    stream = sys.stdin.buffer
    line = stream.readline()
    if line != b'AIA_PRIVATE_INPUT_V1\n':
        line = stream.readline()
    if line != b'AIA_PRIVATE_INPUT_V1\n':
        raise SystemExit('Private framing failed')
    request = json.load(stream)
    release_name = request['release']
    if not re.fullmatch(r'lan-\d{8}-[a-f0-9]{8}', release_name):
        raise SystemExit('Invalid immutable release')
    root = Path('/volume1/docker/aia-media-ecosystem')
    private = root / '.private'
    release = root / 'releases' / release_name
    if (root / 'current').resolve() != release:
        raise SystemExit('Promote and verify the candidate images first')
    if (release / 'source.sha256').read_text().strip() != request['sha256']:
        raise SystemExit('Source receipt differs')
    os.umask(0o077)
    lock = (private / 'backup.lock').open('a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    stamp = time.strftime('%Y%m%dT%H%M%SZ', time.gmtime())
    checkpoint = private / ('ingress-' + stamp)
    checkpoint.mkdir(mode=0o700)
    proxy_config = request.get('proxyConfig', (release / 'infra/proxy/hostname.Caddyfile').read_text())
    proxy_file = checkpoint / 'Caddyfile'
    proxy_file.write_text(proxy_config)
    compose_env = private / 'compose.env'
    override = private / 'ingress.override.yaml'
    old_env = compose_env.read_bytes()
    old_override = override.read_bytes()
    (checkpoint / 'compose.env').write_bytes(old_env)
    (checkpoint / 'ingress.override.yaml').write_bytes(old_override)
    rows = json.loads(run(['docker', 'inspect', 'aia-media-api',
                          'aia-media-gateway', 'resourcespace',
                          'resourcespace-db', 'aia-media-gokapi']).stdout)
    api = next(row for row in rows if row['Name'] == '/aia-media-api')
    gateway = next(row for row in rows if row['Name'] == '/aia-media-gateway')
    gateway_ip = gateway['NetworkSettings']['Networks']['aia-media_edge']['IPAddress']
    ipaddress.IPv4Address(gateway_ip)
    registry = Path(next(m['Source'] for m in api['Mounts']
                         if m['Destination'] == '/data')) / 'registry.sqlite'
    db = sqlite3.connect('file:' + str(registry) + '?mode=ro', uri=True)
    if db.execute("SELECT count(*) FROM transfers WHERE state='draft'").fetchone()[0] or db.execute('SELECT count(*) FROM files WHERE finalizing=1').fetchone()[0]:
        raise SystemExit('An upload is in progress. Retry after it completes')
    snapshots = {table: db.execute('SELECT * FROM ' + table + ' ORDER BY rowid').fetchall()
                 for table in ['users', 'invitations', 'profile_photos', 'background_photos']}
    sessions = db.execute('SELECT * FROM sessions WHERE expires>?',
                          (int(time.time() * 1000),)).fetchall()
    app_digest = hashlib.sha256((private / 'app.env').read_bytes()).hexdigest()
    encrypted = checkpoint / 'configuration-registry.tar.cms'
    with tempfile.TemporaryDirectory(dir=private, prefix='ingress-backup-') as temporary:
        stage = Path(temporary)
        destination = sqlite3.connect(stage / 'registry.sqlite')
        db.backup(destination)
        if destination.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
            raise SystemExit('Registry checkpoint integrity failed')
        destination.close()
        for name in ['app.env', 'compose.env', 'ingress.override.yaml', 'Caddyfile']:
            shutil.copy2(private / name, stage / name)
        for mount in gateway['Mounts']:
            if mount['Destination'] in ['/data', '/config']:
                shutil.copytree(mount['Source'], stage / mount['Destination'][1:],
                                ignore=lambda directory, names: [name for name in names
                                    if (Path(directory) / name).is_socket()])
            elif mount['Destination'].startswith('/etc/caddy/'):
                shutil.copy2(mount['Source'], stage / ('gateway-' + Path(mount['Destination']).name))
            elif mount['Destination'] == '/certs':
                shutil.copytree(mount['Source'], stage / 'certificates')
        with encrypted.open('xb') as output:
            archive = subprocess.Popen(['tar', '-C', temporary, '-cf', '-', '.'], stdout=subprocess.PIPE)
            # stdout is the encrypted archive, never the operator channel.
            subprocess.run(['openssl', 'cms', '-encrypt', '-binary', '-aes-256-gcm',
                            '-stream', '-outform', 'DER', '-recip',
                            str(private / 'recovery-recipient.pem')],
                           stdin=archive.stdout, stdout=output, stderr=subprocess.PIPE,
                           check=True, timeout=60)
            archive.stdout.close()
            if archive.wait(timeout=10):
                raise SystemExit('Configuration archive failed')
    settings = dict(line.split('=', 1) for line in old_env.decode().splitlines() if '=' in line)
    app_settings = dict(line.split('=', 1) for line in (private / 'app.env').read_text().splitlines() if '=' in line)
    tls = private / 'ingress-tls.caddy'
    certificates = private / 'ingress-certificates'
    certificates.mkdir(mode=0o700, exist_ok=True)
    if not tls.exists():
        tls.write_text('tls internal\n')
    settings.update({
        'AIA_CADDY_CONFIG': str(proxy_file),
        'AIA_MEDIA_HOST': 'media.aia.test',
        'AIA_TRANSFER_HOST': 'transfer.aia.test',
        'AIA_NAS_BIND': '192.168.250.80',
        'AIA_HTTPS_PORT': '8443',
        'AIA_GATEWAY_IPV4': gateway_ip,
        'AIA_MEDIA_ORIGIN': app_settings['AIA_MEDIA_ORIGIN'],
        'AIA_TRANSFER_ORIGIN': app_settings['AIA_TRANSFER_ORIGIN'],
        'AIA_ADDITIONAL_ORIGINS': 'https://media.aia.test:8443,https://transfer.aia.test:8443',
        'AIA_TLS_CONFIG': str(tls),
        'AIA_TLS_DIRECTORY': str(certificates),
        'AIA_COMPAT_CONFIG': str(release / 'infra/proxy/lan-compat.Caddyfile'),
    })
    new_env = ''.join(key + '=' + value + '\n' for key, value in settings.items()).encode()
    template = (release / 'infra/compose/hostname.override.yaml').read_text()
    template = template.replace('    ports: !override\n', '    ports: !override\n      - "${AIA_NAS_BIND}:8444:8444/tcp"\n')
    template = template.replace('    volumes:\n', '    volumes:\n      - "${AIA_CADDY_CONFIG}:/etc/caddy/Caddyfile:ro"\n')
    staged_env = checkpoint / 'candidate.env'
    staged_override = checkpoint / 'candidate.override.yaml'
    staged_env.write_bytes(new_env)
    staged_override.write_text(template)

    def compose(env_file, overlay, *arguments):
        return run(['docker', 'compose', '--env-file', str(env_file),
                    '-f', str(release / 'infra/compose/compose.yaml'),
                    '-f', str(overlay), *arguments], timeout=180)

    effective = json.loads(compose(staged_env, staged_override, 'config', '--format', 'json').stdout)
    for name, service in effective['services'].items():
        if name != 'gateway' and service.get('ports'):
            raise SystemExit('An internal service would acquire a host port')
    ports = effective['services']['gateway']['ports']
    if {(p['host_ip'], int(p['published'])) for p in ports} != {('192.168.250.80', 8443), ('192.168.250.80', 8444)}:
        raise SystemExit('Unexpected gateway publications')
    # Validation needs neither a live endpoint nor the reserved gateway address.
    run(['docker', 'run', '--rm', '--network', 'none',
         '-e', 'AIA_MEDIA_HOST=' + settings['AIA_MEDIA_HOST'],
         '-e', 'AIA_TRANSFER_HOST=' + settings['AIA_TRANSFER_HOST'],
         '-v', settings['AIA_CADDY_CONFIG'] + ':/etc/caddy/Caddyfile:ro',
         '-v', str(tls) + ':/etc/caddy/tls.caddy:ro',
         '-v', settings['AIA_COMPAT_CONFIG'] + ':/etc/caddy/compat.caddy:ro',
         gateway['Config']['Image'], 'caddy', 'validate', '--config',
         '/etc/caddy/Caddyfile'], timeout=30)
    protected = {c['Name']: (c['Id'], c['State']['StartedAt']) for c in rows
                 if c['Name'] not in ['/aia-media-api', '/aia-media-gateway']}
    changed = False
    try:
        changed = True
        atomic_write(compose_env, new_env)
        atomic_write(override, template.encode())
        compose(compose_env, override, 'up', '-d', '--no-deps', '--no-build', 'api', 'gateway')
        for attempt in range(45):
            live = json.loads(run(['docker', 'inspect', 'aia-media-api', 'aia-media-gateway']).stdout)
            if live[0]['State'].get('Health', {}).get('Status') == 'healthy' and live[1]['State']['Running']:
                break
            time.sleep(2)
        else:
            raise RuntimeError('Ingress health deadline exceeded')
        if live[1]['NetworkSettings']['Networks']['aia-media_edge']['IPAddress'] != gateway_ip:
            raise RuntimeError('Reserved gateway address differs')
        for table, previous in snapshots.items():
            if db.execute('SELECT * FROM ' + table + ' ORDER BY rowid').fetchall() != previous:
                raise RuntimeError('Existing account data changed in ' + table)
        now = int(time.time() * 1000)
        for session in sessions:
            if session[2] > now and db.execute('SELECT * FROM sessions WHERE hash=?', (session[0],)).fetchone() != session:
                raise RuntimeError('An existing valid staff session was lost')
        if hashlib.sha256((private / 'app.env').read_bytes()).hexdigest() != app_digest:
            raise RuntimeError('Private credentials changed')
        after = json.loads(run(['docker', 'inspect', *[n[1:] for n in protected]]).stdout)
        if any((c['Id'], c['State']['StartedAt']) != protected[c['Name']] for c in after):
            raise RuntimeError('A source engine restarted')
        report = {'deployed': True, 'release': release_name, 'checkpoint': str(checkpoint),
                  'encryptedBackupSha256': hashlib.sha256(encrypted.read_bytes()).hexdigest(),
                  'accountsPreserved': len(snapshots['users']), 'validSessionsPreserved': True,
                  'privateAppEnvironmentUnchanged': True, 'sourceEnginesUnchanged': True,
                  'gatewayAddress': gateway_ip, 'sharedHostnamePort': 8443,
                  'lanCompatibilityPort': 8444, 'publicNetworkingChanged': False}
        report['proxySha256'] = hashlib.sha256(proxy_file.read_bytes()).hexdigest()
        (checkpoint / 'receipt.json').write_text(json.dumps(report, indent=2) + '\n')
        print(json.dumps(report))
    except BaseException:
        if changed:
            atomic_write(compose_env, old_env)
            atomic_write(override, old_override)
            compose(compose_env, override, 'up', '-d', '--no-deps', '--no-build', 'api', 'gateway')
        raise
    finally:
        db.close()


if __name__ == '__main__':
    main()
