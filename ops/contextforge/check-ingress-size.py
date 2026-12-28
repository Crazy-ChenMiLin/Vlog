"""Verify the private ingress body ceiling without sending an oversized body or any credentials."""
import argparse
import http.client
from pathlib import Path
import re
import ssl
import sys
from urllib.parse import urlsplit


LIMIT = 256 * 1024


def verify(url, ca):
    endpoint = urlsplit(url)
    if (endpoint.scheme != 'https' or not endpoint.hostname or endpoint.username is not None
            or endpoint.query or endpoint.fragment or not re.fullmatch(r'/servers/[a-f0-9]{32}/mcp', endpoint.path)):
        raise ValueError('Expected an approved private virtual-server HTTPS URL')
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.load_verify_locations(cafile=str(ca))
    for status in (413, 401):
        connection = http.client.HTTPSConnection(endpoint.hostname, endpoint.port or 443, timeout=8, context=context)
        try:
            if status == 413:
                connection.putrequest('POST', endpoint.path)
                connection.putheader('Content-Type', 'application/json')
                connection.putheader('Content-Length', str(LIMIT + 1))
                connection.putheader('Expect', '100-continue')
                connection.endheaders()  # Deliberately no body is ever sent.
            else:
                connection.request('POST', endpoint.path, body=b'{}', headers={'Content-Type': 'application/json'})
            with connection.getresponse() as response:
                if response.status != status:
                    print(f'Expected HTTP {status}, received HTTP {response.status}.', file=sys.stderr)
                    return False
        finally:
            connection.close()
    print('Oversized declaration rejected (413); a normal anonymous request reaches authentication (401).')
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--ca-file', required=True, type=Path)
    args = parser.parse_args()
    try:
        return 0 if verify(args.url, args.ca_file) else 1
    except (OSError, ValueError, http.client.HTTPException) as exc:
        print(f'Ingress size check failed ({type(exc).__name__}).', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
