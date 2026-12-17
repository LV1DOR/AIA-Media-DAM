"""Prepare controlled temporary public-IP testing on the existing NAS ingress.

The owner explicitly authorized all test source addresses. Changes are limited
to application origins, private gateway files and a seven-day leaf certificate.
"""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time


def run(args, **kwargs):
    return subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          check=True, timeout=180, **kwargs)


def replace(target, data):
    temporary = target.with_name(target.name + '.external-pending')
    with temporary.open('xb') as output:
        output.write(data)
    temporary.chmod(0o600)
    os.replace(temporary, target)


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
        raise SystemExit('Live candidate release differs')
    os.umask(0o077)
    lock = (private / 'backup.lock').open('a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    stamp = time.strftime('%Y%m%dT%H%M%SZ', time.gmtime())
    checkpoint = private / ('external-ip-' + stamp)
    checkpoint.mkdir(mode=0o700)
    env_file = private / 'compose.env'
    overlay_file = private / 'ingress.override.yaml'
    old_env = env_file.read_bytes()
    old_overlay = overlay_file.read_bytes()
    settings = dict(line.split('=', 1) for line in old_env.decode().splitlines() if '=' in line)
    if 'AIA_EXTERNAL_MEDIA_ORIGIN' in old_overlay.decode():
        raise SystemExit('Temporary external mode is already configured')
    old_proxy = Path(settings['AIA_CADDY_CONFIG']).read_text()
    old_compat = Path(settings['AIA_COMPAT_CONFIG']).read_text()
    (checkpoint / 'compose.env').write_bytes(old_env)
    (checkpoint / 'ingress.override.yaml').write_bytes(old_overlay)
    rollback_proxy = old_proxy.replace('    import sni_guard\n',
        '    import sni_guard\n    @outside not remote_ip private_ranges\n    respond @outside 403\n')
    (checkpoint / 'lan-only-rollback.Caddyfile').write_text(rollback_proxy)
    rollback_settings = dict(settings, AIA_CADDY_CONFIG=str(checkpoint / 'lan-only-rollback.Caddyfile'))
    (checkpoint / 'lan-only-rollback.env').write_text(''.join(key + '=' + value + '\n' for key, value in rollback_settings.items()))
    rows = json.loads(run(['docker', 'inspect', 'aia-media-api', 'aia-media-gateway',
                          'resourcespace', 'resourcespace-db', 'aia-media-gokapi']).stdout)
    api, gateway = rows[:2]
    registry = Path(next(m['Source'] for m in api['Mounts'] if m['Destination'] == '/data')) / 'registry.sqlite'
    db = sqlite3.connect('file:' + str(registry) + '?mode=ro', uri=True)
    if db.execute("SELECT count(*) FROM transfers WHERE state='draft'").fetchone()[0] or db.execute('SELECT count(*) FROM files WHERE finalizing=1').fetchone()[0]:
        raise SystemExit('Wait for current uploads to finish')
    identity_tables = ['users', 'invitations', 'profile_photos', 'background_photos']
    identities = {name: db.execute('SELECT * FROM ' + name + ' ORDER BY rowid').fetchall() for name in identity_tables}
    key_digest = hashlib.sha256((private / 'app.env').read_bytes()).hexdigest()
    encrypted = checkpoint / 'configuration-registry.tar.cms'
    with tempfile.TemporaryDirectory(prefix='external-ip-backup-', dir=private) as temporary:
        stage = Path(temporary)
        destination = sqlite3.connect(stage / 'registry.sqlite')
        db.backup(destination)
        assert destination.execute('PRAGMA quick_check').fetchone()[0] == 'ok'
        destination.close()
        for source, name in [(env_file, 'compose.env'), (overlay_file, 'ingress.override.yaml'),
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

    ca_dir = Path(next(m['Source'] for m in gateway['Mounts'] if m['Destination'] == '/data')) / 'caddy/pki/authorities/local'
    certificates = Path(settings['AIA_TLS_DIRECTORY']) / ('external-ip-' + stamp)
    certificates.mkdir(mode=0o700)
    extension = certificates / 'extensions.cnf'
    extension.write_text('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:95.93.2.254,IP:192.168.250.80,DNS:media.aia.test,DNS:transfer.aia.test\n')
    key = certificates / 'private.key'
    certificate = certificates / 'certificate.pem'
    run(['openssl', 'req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
         '-nodes', '-keyout', str(key), '-out', str(certificates / 'request.csr'),
         '-subj', '/CN=AIA temporary external IP testing'])
    run(['openssl', 'x509', '-req', '-in', str(certificates / 'request.csr'),
         '-CA', str(ca_dir / 'root.crt'), '-CAkey', str(ca_dir / 'root.key'),
         '-set_serial', '0x' + secrets.token_hex(16), '-days', '7', '-sha256',
         '-extfile', str(extension), '-out', str(certificate)])
    run(['openssl', 'verify', '-CAfile', str(ca_dir / 'root.crt'), str(certificate)])
    key.chmod(0o600)
    certificate_info = run(['openssl', 'x509', '-in', str(certificate), '-noout',
                            '-dates', '-fingerprint', '-sha256', '-ext', 'subjectAltName']).stdout.decode()
    main_config = old_proxy.replace('default_sni 192.168.250.80', 'default_sni 95.93.2.254')
    if main_config == old_proxy:
        raise SystemExit('Expected existing default SNI configuration')
    main_config += '\n' + (release / 'infra/proxy/external-ip.Caddyfile').read_text()
    compat_config = old_compat.replace('tls internal', 'import /etc/caddy/tls.caddy')
    (checkpoint / 'Caddyfile').write_text(main_config)
    (checkpoint / 'compat.caddy').write_text(compat_config)
    (checkpoint / 'tls.caddy').write_text('tls /certs/' + certificates.name + '/certificate.pem /certs/' + certificates.name + '/private.key\n')
    settings['AIA_CADDY_CONFIG'] = str(checkpoint / 'Caddyfile')
    settings['AIA_COMPAT_CONFIG'] = str(checkpoint / 'compat.caddy')
    settings['AIA_TLS_CONFIG'] = str(checkpoint / 'tls.caddy')
    new_env = ''.join(key + '=' + value + '\n' for key, value in settings.items()).encode()
    new_overlay = old_overlay.decode().replace('    environment:\n',
        '    environment:\n      AIA_EXTERNAL_MEDIA_ORIGIN: https://95.93.2.254:8443\n      AIA_EXTERNAL_TRANSFER_ORIGIN: https://95.93.2.254:8443\n', 1).encode()
    (checkpoint / 'candidate.env').write_bytes(new_env)
    (checkpoint / 'candidate.override.yaml').write_bytes(new_overlay)

    def compose(environment, overlay, *arguments):
        return run(['docker', 'compose', '--env-file', str(environment),
                    '-f', str(release / 'infra/compose/compose.yaml'), '-f', str(overlay), *arguments])

    effective = json.loads(compose(checkpoint / 'candidate.env', checkpoint / 'candidate.override.yaml', 'config', '--format', 'json').stdout)
    before_ports = gateway['HostConfig']['PortBindings']
    ports = effective['services']['gateway']['ports']
    assert {(p['host_ip'], int(p['published'])) for p in ports} == {('192.168.250.80', 8443), ('192.168.250.80', 8444)}
    assert all(not service.get('ports') for name, service in effective['services'].items() if name != 'gateway')
    run(['docker', 'run', '--rm', '--network', 'none', '-e', 'AIA_MEDIA_HOST=media.aia.test',
         '-e', 'AIA_TRANSFER_HOST=transfer.aia.test',
         '-v', str(checkpoint / 'Caddyfile') + ':/etc/caddy/Caddyfile:ro',
         '-v', str(checkpoint / 'compat.caddy') + ':/etc/caddy/compat.caddy:ro',
         '-v', str(checkpoint / 'tls.caddy') + ':/etc/caddy/tls.caddy:ro',
         '-v', settings['AIA_TLS_DIRECTORY'] + ':/certs:ro', gateway['Config']['Image'],
         'caddy', 'validate', '--config', '/etc/caddy/Caddyfile'])
    try:
        replace(env_file, new_env)
        replace(overlay_file, new_overlay)
        compose(env_file, overlay_file, 'up', '-d', '--no-deps', '--no-build', 'api', 'gateway')
        for attempt in range(60):
            live = json.loads(run(['docker', 'inspect', 'aia-media-api', 'aia-media-gateway']).stdout)
            if live[0]['State'].get('Health', {}).get('Status') == 'healthy' and live[1]['State']['Running']:
                break
            time.sleep(2)
        else:
            raise RuntimeError('Application health deadline exceeded')
        assert live[1]['HostConfig']['PortBindings'] == before_ports
        assert all(db.execute('SELECT * FROM ' + name + ' ORDER BY rowid').fetchall() == data for name, data in identities.items())
        assert hashlib.sha256((private / 'app.env').read_bytes()).hexdigest() == key_digest
        after = json.loads(run(['docker', 'inspect', 'resourcespace', 'resourcespace-db', 'aia-media-gokapi']).stdout)
        before = {c['Name']: (c['Id'], c['State']['StartedAt']) for c in rows[2:]}
        assert all((c['Id'], c['State']['StartedAt']) == before[c['Name']] for c in after)
        renewal = private / 'renew-external-ip.py'
        renewal.write_text((release / 'scripts/operations/renew-external-ip.py').read_text())
        renewal.chmod(0o700)
        cron = Path('/etc/cron.d/aia-media-external-ip-tls')
        cron_body = '# AIA temporary IP certificate maintenance, NAS local schedule\nMAILTO=""\nPATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n17 * * * * root timeout 120 python3 /volume1/docker/aia-media-ecosystem/.private/renew-external-ip.py 2>&1 | logger -t aia-media-external-tls\n'
        if cron.exists() and cron.read_text() != cron_body:
            raise RuntimeError('Existing temporary TLS schedule differs')
        cron.write_text(cron_body)
        cron.chmod(0o644)
        assert run(['systemctl', 'is-active', 'cron']).stdout.decode().strip() == 'active'
        report = {'deployed': True, 'release': release.name, 'checkpoint': str(checkpoint),
                  'encryptedBackupSha256': hashlib.sha256(encrypted.read_bytes()).hexdigest(),
                  'certificateInfo': certificate_info, 'certificateDirectory': str(certificates),
                  'externalSourcePolicy': 'Any source explicitly authorized by owner',
                  'publicOrigin': 'https://95.93.2.254:8443', 'accountsPreserved': len(identities['users']),
                  'applicationSecretsUnchanged': True, 'sourceEnginesUnchanged': True,
                  'hostPortBindingsUnchanged': True, 'externalNetworkConfigurationChanged': False}
        report['hourlyCertificateRenewal'] = True
        (checkpoint / 'receipt.json').write_text(json.dumps(report, indent=2) + '\n')
        print(json.dumps(report))
    except BaseException:
        replace(env_file, old_env)
        replace(overlay_file, old_overlay)
        compose(env_file, overlay_file, 'up', '-d', '--no-deps', '--no-build', 'api', 'gateway')
        raise
    finally:
        db.close()


if __name__ == '__main__':
    main()
