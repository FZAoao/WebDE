#!/usr/bin/env python3
"""Minimal PTY bridge for WebDE.

Spawns an interactive shell on a pseudo terminal and proxies raw terminal
output to stdout. Control messages arrive as JSON lines on stdin:
  {"type":"input","data":"..."}
  {"type":"resize","cols":80,"rows":24}
"""

import errno
import fcntl
import json
import os
import pty
import select
import signal
import struct
import sys
import termios
import time


def clamp_int(value, low, high, fallback):
    try:
        number = int(value)
    except (TypeError, ValueError):
        number = fallback
    return max(low, min(high, number))


def set_winsize(fd, rows, cols):
    rows = clamp_int(rows, 1, 300, 24)
    cols = clamp_int(cols, 2, 500, 80)
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
    except OSError:
        pass


def write_all(fd, data):
    view = memoryview(data)
    while view:
        try:
            written = os.write(fd, view)
        except InterruptedError:
            continue
        if written <= 0:
            return False
        view = view[written:]
    return True


def main():
    shell = sys.argv[1] if len(sys.argv) > 1 else "/bin/bash"
    cwd = sys.argv[2] if len(sys.argv) > 2 else "/"
    cols = clamp_int(sys.argv[3] if len(sys.argv) > 3 else 80, 2, 500, 80)
    rows = clamp_int(sys.argv[4] if len(sys.argv) > 4 else 24, 1, 300, 24)

    if not (os.path.isfile(shell) and os.access(shell, os.X_OK)):
        shell = "/bin/bash"

    env = os.environ.copy()
    env["TERM"] = "xterm-256color"
    env.setdefault("COLORTERM", "truecolor")
    env.setdefault("LANG", "C.UTF-8")
    env["WEBDE_TERMINAL"] = "1"

    try:
        os.chdir(cwd)
    except OSError:
        try:
            os.chdir("/")
        except OSError:
            pass

    try:
        pid, master = pty.fork()
    except OSError as error:
        sys.stderr.write(f"无法创建伪终端: {error}\n")
        return 126

    if pid == 0:
        try:
            os.execvpe(shell, [shell, "-i"], env)
        except OSError:
            try:
                os.execvpe("/bin/bash", ["/bin/bash", "-i"], env)
            except OSError:
                os._exit(127)

    set_winsize(master, rows, cols)

    child_alive = True
    child_status = None
    stdin_open = True
    stdin_buffer = b""
    exit_deadline = None

    def cleanup_child():
        nonlocal child_alive
        if not child_alive:
            return
        try:
            os.kill(pid, signal.SIGHUP)
        except OSError:
            pass
        deadline = time.time() + 0.6
        while time.time() < deadline:
            try:
                waited, _ = os.waitpid(pid, os.WNOHANG)
                if waited == pid:
                    child_alive = False
                    return
            except ChildProcessError:
                child_alive = False
                return
            time.sleep(0.02)
        try:
            os.kill(pid, signal.SIGKILL)
        except OSError:
            pass
        try:
            os.waitpid(pid, 0)
        except OSError:
            pass
        child_alive = False

    def handle_signal(signum, _frame):
        try:
            os.close(master)
        except OSError:
            pass
        cleanup_child()
        os._exit(128 + signum)

    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGHUP, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)

    try:
        while True:
            read_fds = [master]
            if stdin_open:
                read_fds.append(0)
            timeout = 0.05 if child_status is not None else 0.5
            try:
                readable, _, _ = select.select(read_fds, [], [], timeout)
            except InterruptedError:
                continue
            except (OSError, ValueError):
                break

            if master in readable:
                try:
                    data = os.read(master, 65536)
                except OSError as error:
                    if error.errno in (errno.EAGAIN, errno.EINTR):
                        continue
                    data = b""
                if not data:
                    break
                if not write_all(1, data):
                    break
                if child_status is not None:
                    exit_deadline = time.time() + 0.2

            if stdin_open and 0 in readable:
                try:
                    chunk = os.read(0, 65536)
                except OSError as error:
                    if error.errno in (errno.EAGAIN, errno.EINTR):
                        continue
                    chunk = b""
                if not chunk:
                    stdin_open = False
                    break
                stdin_buffer += chunk
                if len(stdin_buffer) > 4 * 1024 * 1024:
                    stdin_buffer = b""
                while b"\n" in stdin_buffer:
                    line, stdin_buffer = stdin_buffer.split(b"\n", 1)
                    if not line.strip():
                        continue
                    try:
                        message = json.loads(line.decode("utf-8"))
                    except (ValueError, UnicodeDecodeError):
                        continue
                    kind = message.get("type")
                    if kind == "input":
                        text = message.get("data", "")
                        if isinstance(text, str) and text:
                            if not write_all(master, text.encode("utf-8")):
                                stdin_open = False
                                break
                    elif kind == "resize":
                        set_winsize(master, message.get("rows", rows), message.get("cols", cols))
                    elif kind == "signal":
                        name = message.get("signal")
                        if name in ("SIGINT", "SIGTERM", "SIGHUP", "SIGKILL"):
                            try:
                                os.kill(pid, getattr(signal, name))
                            except OSError:
                                pass

            if child_status is None and not stdin_open:
                break

            if child_status is None:
                try:
                    waited, status = os.waitpid(pid, os.WNOHANG)
                    if waited == pid:
                        child_status = status
                        child_alive = False
                        exit_deadline = time.time() + 0.25
                except ChildProcessError:
                    child_status = 0
                    child_alive = False
                    break
            else:
                if exit_deadline is not None and time.time() > exit_deadline:
                    break
    finally:
        if child_alive:
            cleanup_child()
        try:
            os.close(master)
        except OSError:
            pass

    if child_status is None:
        return 0
    if os.WIFEXITED(child_status):
        return os.WEXITSTATUS(child_status)
    if os.WIFSIGNALED(child_status):
        return 128 + os.WTERMSIG(child_status)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
    except BrokenPipeError:
        sys.exit(0)
