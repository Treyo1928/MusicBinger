#!/usr/bin/env python3
from http.server import HTTPServer, CGIHTTPRequestHandler

class Handler(CGIHTTPRequestHandler):
    cgi_directories = ['/music-binger/cgi-bin']

HTTPServer(('', 8080), Handler).serve_forever()
