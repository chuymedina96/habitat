"""Static server for the garden, with caching off.

python3 -m http.server caches aggressively, so an edit can be live on disk,
correct in curl, and still stale in the browser — which is indistinguishable
from "the feature was never built". No-store makes every reload honest.
"""
import functools
import http.server
import os
import socketserver

PORT = 8420
# Serve web/ regardless of where this is launched from. Launching it from the
# project root served the repo instead of the app, which looks exactly like the
# page having reverted.
WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    socketserver.TCPServer.allow_reuse_address = True
    handler = functools.partial(NoCache, directory=WEB)
    with socketserver.TCPServer(("127.0.0.1", PORT), handler) as httpd:
        print(f"garden on http://127.0.0.1:{PORT}  (no-cache)")
        httpd.serve_forever()
