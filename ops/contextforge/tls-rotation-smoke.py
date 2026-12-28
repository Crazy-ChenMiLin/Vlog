"""Exercise a private CA rollover on loopback with disposable certificates."""
import argparse
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import ssl
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.request import urlopen
from urllib.error import URLError


class ProbeHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(204)
        self.end_headers()

    def log_message(self, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--openssl', default='openssl', help='Path to the OpenSSL executable')
    args = parser.parse_args()
    with TemporaryDirectory(prefix='cf-tls-rollover-') as tmp:
        root = Path(tmp)

        def openssl(*command):
            result = subprocess.run([args.openssl, *command], cwd=root, capture_output=True, timeout=15)
            if result.returncode:
                raise RuntimeError(f'OpenSSL {command[0]} failed (exit {result.returncode})')

        (root / 'leaf.ext').write_text('subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n'
                                      'basicConstraints=critical,CA:FALSE\n', encoding='ascii')
        for label in ('old', 'new'):
            openssl('req', '-x509', '-nodes', '-newkey', 'rsa:2048', '-days', '3', '-subj', f'/CN=Fixture {label} CA',
                    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
                    '-keyout', f'{label}-ca.key', '-out', f'{label}-ca.pem')
            openssl('req', '-nodes', '-newkey', 'rsa:2048', '-subj', '/CN=Loopback fixture',
                    '-keyout', f'{label}-leaf.key', '-out', f'{label}.csr')
            openssl('x509', '-req', '-days', '2', '-in', f'{label}.csr', '-CA', f'{label}-ca.pem',
                    '-CAkey', f'{label}-ca.key', '-CAcreateserial', '-extfile', 'leaf.ext', '-out', f'{label}-leaf.pem')
        (root / 'overlap.pem').write_bytes((root / 'old-ca.pem').read_bytes() + (root / 'new-ca.pem').read_bytes())
        checker = [sys.executable, str(Path(__file__).with_name('check-ca-window.py')),
                   '--openssl', args.openssl, '--require-ca']
        subprocess.run([*checker, str(root / 'overlap.pem'), '--warn-days', '0'], check=True, timeout=15)
        for certificate, window in (('old-leaf.pem', '0'), ('overlap.pem', '4')):
            result = subprocess.run([*checker, str(root / certificate), '--warn-days', window],
                                    capture_output=True, text=True, timeout=15)
            if result.returncode != 1 or (window == '4' and 'Trust bundle: ROTATE' not in result.stdout):
                raise RuntimeError('CA bundle checks did not reject a leaf or warn before expiry')

        # The deployed pilot pins a self-signed leaf, not a CA. Exercise the
        # migration from that trust model to a CA-issued leaf as a separate case.
        openssl('req', '-x509', '-nodes', '-newkey', 'rsa:2048', '-days', '2', '-subj', '/CN=Pinned fixture leaf',
                '-addext', 'subjectAltName=IP:127.0.0.1', '-addext', 'basicConstraints=critical,CA:FALSE',
                '-keyout', 'pinned-leaf.key', '-out', 'pinned-leaf.pem')
        (root / 'migration.pem').write_bytes((root / 'pinned-leaf.pem').read_bytes() + (root / 'new-ca.pem').read_bytes())

        def handshake(server_label, accepted, rejected):
            with HTTPServer(('127.0.0.1', 0), ProbeHandler) as server:
                context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                context.load_cert_chain(root / f'{server_label}-leaf.pem', root / f'{server_label}-leaf.key')
                server.socket = context.wrap_socket(server.socket, server_side=True)
                worker = Thread(target=server.serve_forever, daemon=True)
                worker.start()
                try:
                    origin = f'https://127.0.0.1:{server.server_port}'
                    for ca in accepted:
                        file = root / ca
                        subprocess.run([sys.executable, str(Path(__file__).with_name('check-pilot-tls.py')),
                                        '--origin', origin, '--ca-file', str(file), '--warn-days', '0'],
                                       check=True, timeout=10, stdout=subprocess.DEVNULL)
                    # Require certificate verification failure, not merely any process/network failure.
                    trust = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
                    trust.load_verify_locations(cafile=str(root / rejected))
                    try:
                        with urlopen(origin, context=trust, timeout=4):
                            raise RuntimeError('The wrong CA unexpectedly accepted the endpoint')
                    except URLError as exc:
                        if not isinstance(exc.reason, ssl.SSLCertVerificationError):
                            raise
                finally:
                    server.shutdown()
                    worker.join(timeout=5)

        handshake('old', ('old-ca.pem', 'overlap.pem'), 'new-ca.pem')
        handshake('new', ('new-ca.pem', 'overlap.pem'), 'old-ca.pem')
        print('PASS: overlap trusts both leaf versions; new-only trust accepts the new leaf and rejects the old leaf.')
        handshake('pinned', ('pinned-leaf.pem', 'migration.pem'), 'new-ca.pem')
        handshake('new', ('new-ca.pem', 'migration.pem'), 'pinned-leaf.pem')
        print('PASS: mixed trust supports moving from a pinned leaf to a CA-issued leaf; CA-only trust rejects the old pin.')


if __name__ == '__main__':
    main()
