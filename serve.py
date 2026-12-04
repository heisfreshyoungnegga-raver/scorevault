#!/usr/bin/env python3
"""7UP BET preview server: serves dist/ and proxies /api/* to the futballbackend
public API (same-origin, so the browser never hits CORS). Run from this dir:
    python3 serve.py        # serves http://127.0.0.1:8099/
"""
import http.server
import socketserver
import urllib.request
import time
import os

UPSTREAM = 'https://futballbackend-production-15ee.up.railway.app'
PORT = 8099
DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'dist')
os.chdir(DIST)


class Handler(http.server.SimpleHTTPRequestHandler):
    def proxy_upstream(self, url, timeout=30, attempts=4, method='GET', body=None, headers=None):
        import subprocess
        for i in range(attempts):
            try:
                cmd = ['curl', '-s', '--max-time', str(timeout),
                     '--retry', '2', '--retry-delay', '2',
                     '-X', method,
                     '-H', 'User-Agent: 7upbet-demo/1.0',
                     '-H', 'Accept: application/json',
                     '-w', '\n%{http_code}\n%{content_type}']
                for hk, hv in (headers or {}).items():
                    cmd += ['-H', hk + ': ' + hv]
                if body:
                    cmd += ['--data-binary', '@/dev/stdin']
                cmd.append(url)
                cp = subprocess.run(
                    cmd,
                    input=body, capture_output=True, timeout=timeout + 10)
                out = cp.stdout
                # split body / http_code / content_type from the tail
                parts = out.rsplit(b'\n', 2)
                if len(parts) == 3:
                    body, code_b, ctype_b = parts
                    code = int(code_b.strip() or 0)
                    # forward any real HTTP status (4xx/5xx from the backend are
                    # legitimate answers, e.g. 401 for bad credentials)
                    if code >= 200:
                        return (code, (ctype_b.decode().strip() or 'application/json'), body or b'{}')
                with open('/tmp/proxy_err.log', 'a') as f:
                    f.write(f'attempt {i+1} curl code={cp.returncode} stderr={cp.stderr[:120]}\n')
            except Exception as e:
                with open('/tmp/proxy_err.log', 'a') as f:
                    f.write(f'attempt {i+1} failed: {type(e).__name__}: {e}\n')
            time.sleep(1.5 * (i + 1))
        return None

    def send_json(self, status, body, ctype='application/json'):
        if isinstance(body, str):
            body = body.encode()
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        # never let proxies/CDNs cache our files
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        super().end_headers()

    def do_GET(self):
        if self.path.startswith('/espn/'):
            # proxy straight to ESPN (same-origin, no CORS issues)
            espn_url = 'https://site.api.espn.com/apis/site/v2/sports/soccer/' + self.path[len('/espn/'):]
            res = self.proxy_upstream(espn_url, timeout=20, attempts=3)
            if res:
                self.send_json(res[0], res[2], res[1])
            else:
                self.send_json(502, '{"error":"espn proxy failed"}')
            return
        if self.path.startswith('/api/'):
            return self.proxy_api()
        return super().do_GET()

    def proxy_api(self):
        length = int(self.headers.get('Content-Length') or 0)
        body = self.rfile.read(length) if length else None
        fwd = {}
        for h in ('Content-Type', 'Authorization'):
            v = self.headers.get(h)
            if v:
                fwd[h] = v

        # AkwaPay intent creation can cold-start ~60s on the provider side
        tmo = 75 if 'akwapay' in self.path else 30
        res = self.proxy_upstream(UPSTREAM + self.path, timeout=tmo, attempts=2,
                                  method=self.command, body=body, headers=fwd)
        if res:
            self.send_json(res[0], res[2], res[1])
        else:
            self.send_json(502, '{"error":"proxy failed"}')

    def do_POST(self):
        if self.path.startswith('/api/'):
            return self.proxy_api()
        return self.send_json(404, '{"error":"not found"}')

    def do_PUT(self):
        if self.path.startswith('/api/'):
            return self.proxy_api()
        return self.send_json(404, '{"error":"not found"}')

    def do_PATCH(self):
        if self.path.startswith('/api/'):
            return self.proxy_api()
        return self.send_json(404, '{"error":"not found"}')

    def do_DELETE(self):
        if self.path.startswith('/api/'):
            return self.proxy_api()
        return self.send_json(404, '{"error":"not found"}')

    def log_message(self, *a):
        pass


socketserver.ThreadingTCPServer.allow_reuse_address = True
with socketserver.ThreadingTCPServer(('127.0.0.1', PORT), Handler) as httpd:
    print(f'7UP BET preview on http://127.0.0.1:{PORT}/  (api -> {UPSTREAM})')
    httpd.serve_forever()
