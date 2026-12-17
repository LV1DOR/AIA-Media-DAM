"""Renew the temporary multi-address leaf while external-IP mode is active."""
import fcntl
import json
import os
from pathlib import Path
import secrets
import shlex
import subprocess
import sys

PRIVATE = Path('/volume1/docker/aia-media-ecosystem/.private')


def run(arguments):
    return subprocess.run(arguments, check=True, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, timeout=30)


def main():
    if os.geteuid() != 0:
        raise SystemExit('Run as the NAS operator')
    if 'AIA_EXTERNAL_TRANSFER_ORIGIN:' not in (PRIVATE / 'ingress.override.yaml').read_text():
        return
    os.umask(0o077)
    lock = (PRIVATE / 'external-ip-tls.lock').open('a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    settings = dict(line.split('=', 1) for line in (PRIVATE / 'compose.env').read_text().splitlines() if '=' in line)
    tokens = shlex.split(Path(settings['AIA_TLS_CONFIG']).read_text())
    if len(tokens) != 3 or tokens[0] != 'tls' or not tokens[1].startswith('/certs/external-ip-'):
        raise SystemExit('Temporary certificate configuration differs')
    directory = Path(settings['AIA_TLS_DIRECTORY']).resolve()
    certificate = directory / tokens[1].removeprefix('/certs/')
    if not certificate.resolve().is_relative_to(PRIVATE / 'ingress-certificates') or certificate.name != 'certificate.pem':
        raise SystemExit('Certificate location differs')
    if '--force' not in sys.argv and subprocess.run(['openssl', 'x509', '-checkend', '172800',
            '-noout', '-in', str(certificate)], stdout=subprocess.PIPE, stderr=subprocess.PIPE).returncode == 0:
        return
    gateway = json.loads(run(['docker', 'inspect', 'aia-media-gateway']).stdout)[0]
    ca = Path(next(m['Source'] for m in gateway['Mounts'] if m['Destination'] == '/data')) / 'caddy/pki/authorities/local'
    pending = certificate.with_name('certificate.pending.pem')
    run(['openssl', 'x509', '-req', '-in', str(certificate.parent / 'request.csr'),
         '-CA', str(ca / 'root.crt'), '-CAkey', str(ca / 'root.key'),
         '-set_serial', '0x' + secrets.token_hex(16), '-days', '7', '-sha256',
         '-extfile', str(certificate.parent / 'extensions.cnf'), '-out', str(pending)])
    run(['openssl', 'verify', '-CAfile', str(ca / 'root.crt'), str(pending)])
    previous = certificate.read_bytes()
    os.replace(pending, certificate)
    try:
        run(['docker', 'exec', 'aia-media-gateway', 'caddy', 'reload', '--force', '--address',
             'unix//config/admin.sock', '--config', '/etc/caddy/Caddyfile'])
    except BaseException:
        pending.write_bytes(previous)
        os.replace(pending, certificate)
        run(['docker', 'exec', 'aia-media-gateway', 'caddy', 'reload', '--force', '--address',
             'unix//config/admin.sock', '--config', '/etc/caddy/Caddyfile'])
        raise
    print(json.dumps({'renewed': True, 'certificate': str(certificate),
                      'details': run(['openssl', 'x509', '-in', str(certificate),
                                      '-noout', '-enddate', '-fingerprint', '-sha256']).stdout.decode()}))


if __name__ == '__main__':
    main()
