"""Launcher for the Satisfying simulations hub.

    python app.py

Shows a small menu. "Run the project" serves this folder on a local web server
and opens it in your browser. If the port is already in use you can stop the
program that holds it, or run on the next free port instead.
"""

import functools
import http.server
import os
import socket
import socketserver
import subprocess
import sys
import threading
import time
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
HOST = "127.0.0.1"
DEFAULT_PORT = 5173


def port_in_use(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.3)
        return s.connect_ex((HOST, port)) == 0


def free_port(start):
    port = start
    while port < start + 200:
        if not port_in_use(port):
            return port
        port += 1
    raise RuntimeError("No free port found near %d" % start)


def pids_on_port(port):
    """PIDs of processes listening on the port."""
    pids = set()
    try:
        if os.name == "nt":
            out = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True).stdout
            for line in out.splitlines():
                parts = line.split()
                if len(parts) >= 5 and parts[3].upper() == "LISTENING" and parts[1].rsplit(":", 1)[-1] == str(port):
                    pids.add(int(parts[4]))
        else:
            out = subprocess.run(["lsof", "-ti", "tcp:%d" % port, "-sTCP:LISTEN"], capture_output=True, text=True).stdout
            pids.update(int(p) for p in out.split())
    except (OSError, ValueError):
        pass
    pids.discard(0)
    pids.discard(os.getpid())
    return sorted(pids)


def process_name(pid):
    try:
        if os.name == "nt":
            out = subprocess.run(["tasklist", "/FI", "PID eq %d" % pid, "/FO", "CSV", "/NH"], capture_output=True, text=True).stdout.strip()
            return out.split(",")[0].strip('"') if out.startswith('"') else "?"
        return subprocess.run(["ps", "-p", str(pid), "-o", "comm="], capture_output=True, text=True).stdout.strip() or "?"
    except OSError:
        return "?"


def kill(pid):
    if os.name == "nt":
        r = subprocess.run(["taskkill", "/PID", str(pid), "/F"], capture_output=True, text=True)
        return r.returncode == 0
    try:
        os.kill(pid, 15)
        return True
    except OSError:
        return False


def pick_port(port):
    """Return a usable port, asking what to do if `port` is taken."""
    if not port_in_use(port):
        return port
    pids = pids_on_port(port)
    who = ", ".join("%s (PID %d)" % (process_name(p), p) for p in pids) or "an unknown program"
    print("\nPort %d is already in use by %s." % (port, who))
    print("  1. Stop that program and use port %d" % port)
    print("  2. Use another free port")
    print("  0. Back")
    choice = input("Choose: ").strip()
    if choice == "1":
        if not pids:
            print("Couldn't find which program holds the port. Using another port instead.")
            return free_port(port + 1)
        for p in pids:
            print(("Stopped" if kill(p) else "Could not stop") + " PID %d" % p)
        for _ in range(20):  # wait for the port to be released
            if not port_in_use(port):
                return port
            time.sleep(0.25)
        print("Port %d is still busy. Using another port instead." % port)
        return free_port(port + 1)
    if choice == "2":
        return free_port(port + 1)
    return None


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = False


def run_project():
    port = pick_port(DEFAULT_PORT)
    if port is None:
        return
    handler = functools.partial(QuietHandler, directory=ROOT)
    try:
        httpd = Server((HOST, port), handler)
    except OSError as e:
        print("Could not start the server on port %d: %s" % (port, e))
        return
    url = "http://localhost:%d/" % port
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    print("\nSatisfying simulations is running at %s" % url)
    webbrowser.open(url)
    try:
        input("Press Enter to stop the server and go back to the menu...")
    except (KeyboardInterrupt, EOFError):
        print()
    httpd.shutdown()
    httpd.server_close()
    print("Server stopped.")


def main():
    while True:
        print("\n=== Satisfying simulations ===")
        print("1. Run the project")
        print("0. Exit")
        try:
            choice = input("Choose: ").strip()
        except (KeyboardInterrupt, EOFError):
            print()
            break
        if choice == "1":
            run_project()
        elif choice == "0":
            break
        else:
            print("Please enter 1 or 0.")
    print("Bye!")


if __name__ == "__main__":
    sys.exit(main())
