import os
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import webview


HOST = "127.0.0.1"
PORT = 4173


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_server():
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        os.chdir(sys._MEIPASS)
    else:
        os.chdir(os.path.dirname(os.path.abspath(__file__)))
    server = ThreadingHTTPServer((HOST, PORT), QuietHandler)
    server.serve_forever()


def main():
    server_thread = threading.Thread(target=start_server, daemon=True)
    server_thread.start()

    window = webview.create_window(
        "NOVA Chart",
        f"http://{HOST}:{PORT}/",
        width=1440,
        height=900,
        min_size=(960, 600),
        text_select=True,
    )
    webview.start(debug=False, gui="edgechromium")


if __name__ == "__main__":
    main()
