"""Synthetic MCP upstream for isolated timing tests; never publish its port."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Lock
import time


ATTEMPT_LOCK = Lock()


def delay(phase):
    if Path('/tmp/slow-' + phase).exists():
        time.sleep(5)
    elif Path('/tmp/stack-lifecycle').exists():
        # Each phase remains below the 2s fixture limit, while all three exceed it.
        time.sleep(1.1)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, value=None, session=False):
        body = json.dumps(value).encode() if value is not None else b''
        self.send_response(status)
        self.send_header('Content-Length', str(len(body)))
        if body:
            self.send_header('Content-Type', 'application/json')
        if session:
            self.send_header('Mcp-Session-Id', 'lifecycle-fixture-session')
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        self.reply(405)

    def do_DELETE(self):
        delay('delete')
        self.reply(204)

    def do_POST(self):
        length = int(self.headers.get('Content-Length', 0))
        if self.path != '/mcp' or not 0 < length <= 16384:
            return self.reply(400)
        data = json.loads(self.rfile.read(length))
        method = data.get('method')
        if method == 'initialize':
            delay('init')
            result = {'protocolVersion': data['params']['protocolVersion'], 'capabilities': {'tools': {}},
                      'serverInfo': {'name': 'lifecycle-fixture', 'version': '1'}}
        elif method == 'tools/list':
            result = {'tools': [{'name': 'lifecycle_probe', 'description': 'Read-only fixture',
                                 'inputSchema': {'type': 'object', 'properties': {}}}]}
        elif method == 'tools/call':
            if Path('/tmp/observe-cancel').exists():
                with ATTEMPT_LOCK, Path('/tmp/call-attempts').open('a', encoding='ascii') as attempts:
                    attempts.write('call\n')
                Path('/tmp/call-started').touch()
                deadline = time.monotonic() + 8
                while not Path('/tmp/release-call').exists() and time.monotonic() < deadline:
                    time.sleep(0.02)
                if Path('/tmp/release-call').exists():
                    Path('/tmp/call-finished').touch()
            delay('call')
            result = {'content': [{'type': 'text', 'text': 'fixture'}], 'isError': False}
        elif 'id' not in data:
            return self.reply(202)
        else:
            return self.reply(200, {'jsonrpc': '2.0', 'id': data['id'], 'error': {'code': -32601, 'message': 'Unsupported fixture method'}})
        self.reply(200, {'jsonrpc': '2.0', 'id': data['id'], 'result': result}, session=method == 'initialize')


if __name__ == '__main__':
    ThreadingHTTPServer(('0.0.0.0', 9080), Handler).serve_forever()
