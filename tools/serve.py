#!/usr/bin/env python3
"""Local preview server that mirrors GitHub Pages.

Serves the repo at http://localhost:8000/Accidental-Graphics/ (same subfolder as
https://overgrootoma.github.io/Accidental-Graphics/), so paths that would break online
also break here. Files are sent with no-cache headers: a reload always shows your
latest edit. Opening index.html directly (file://) does not work, because the pages
load content/*.json with fetch().

Usage: python3 tools/serve.py [port]
"""
import http.server
import os
import socketserver
import sys
import webbrowser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREFIX = "/Accidental-Graphics"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def _route(self):
        path = self.path.split("?", 1)[0]
        if path == PREFIX:
            self.send_response(301)
            self.send_header("Location", PREFIX + "/")
            self.end_headers()
            return False
        if not path.startswith(PREFIX + "/"):
            if path in ("/", ""):
                self.send_response(302)
                self.send_header("Location", PREFIX + "/")
                self.end_headers()
            else:
                # Like GitHub Pages: a root-relative path ("/images/x.png") is a 404 there too.
                self.send_error(404, "Not under " + PREFIX + "/ (use relative paths)")
            return False
        self.path = self.path[len(PREFIX):]
        return True

    def do_GET(self):
        if self._route():
            super().do_GET()

    def do_HEAD(self):
        if self._route():
            super().do_HEAD()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    url = f"http://localhost:{PORT}{PREFIX}/"
    try:
        httpd = Server(("127.0.0.1", PORT), Handler)
    except OSError:
        print(f"Port {PORT} is already in use: the site is probably already running at {url}")
        webbrowser.open(url)
        sys.exit(0)
    print(f"Accidental Graphics runs locally at {url}")
    print("Close this window or press Ctrl+C to stop.")
    webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
