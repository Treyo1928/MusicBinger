#!/usr/bin/env python3
"""
Dev: run from the project root — serves at http://localhost:8080/
Prod: run from /var/www — serves the music-binger/ subdir at the right path
"""
import copy, os, subprocess
from http import HTTPStatus
from http.server import CGIHTTPRequestHandler, ThreadingHTTPServer


class Handler(CGIHTTPRequestHandler):
    # Works for both dev (/cgi-bin/) and prod (/music-binger/cgi-bin/)
    cgi_directories = ['/cgi-bin', '/music-binger/cgi-bin']

    def run_cgi(self):
        # Strip query string before resolving the script file path
        path = self.path
        query = ''
        if '?' in path:
            path, query = path.split('?', 1)

        scriptfile = self.translate_path(path)

        env = copy.deepcopy(os.environ)
        env.update({
            'SERVER_SOFTWARE': self.version_string(),
            'SERVER_NAME': self.server.server_name,
            'GATEWAY_INTERFACE': 'CGI/1.1',
            'SERVER_PROTOCOL': self.protocol_version,
            'SERVER_PORT': str(self.server.server_port),
            'REQUEST_METHOD': self.command,
            'SCRIPT_NAME': path,
            'QUERY_STRING': query,
            'REMOTE_ADDR': self.client_address[0],
            'CONTENT_TYPE': self.headers.get('content-type', ''),
            'CONTENT_LENGTH': self.headers.get('content-length', ''),
        })

        try:
            nbytes = int(self.headers.get('content-length', 0))
        except (TypeError, ValueError):
            nbytes = 0
        body = self.rfile.read(nbytes) if nbytes > 0 else b''

        self.send_response(HTTPStatus.OK, 'Script output follows')
        self.flush_headers()

        try:
            proc = subprocess.Popen(
                ['python3', scriptfile],
                env=env,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            stdout, stderr = proc.communicate(input=body, timeout=300)
        except subprocess.TimeoutExpired:
            proc.kill()
            stdout, _ = proc.communicate()
            self.log_error('CGI script timed out')
        except Exception as e:
            self.log_error('CGI error: %s', str(e))
            return

        if stderr:
            self.log_error('CGI stderr: %s', stderr.decode('utf-8', errors='replace'))

        self.wfile.write(stdout)
        self.wfile.flush()


ThreadingHTTPServer(('', 8080), Handler).serve_forever()
