#!/usr/bin/env python3
"""One heavy run at a time on this machine, shared by every worktree (Spec 18, Taking turns).

  npm run queue -- [--timed] --label "BL-053 LAB-10" -- <command> [args...]
  npm run queue -- status      who is running, who is waiting
  npm run queue -- log         the last 30 runs

First come, first served. The command's output and exit code pass through. --timed also waits
(up to 3 minutes) for the machine to go quiet first. The lock belongs to the process, so a
crashed or stopped run frees its turn by itself.
"""
import fcntl, json, os, re, signal, subprocess, sys, time


def state_dir():
    """In the git folder that all worktrees of the clone share. QUEUE_DIR: a line of its own, for the tests."""
    own = os.environ.get("QUEUE_DIR")
    if own:
        return own
    git = subprocess.run(["git", "-C", os.path.dirname(os.path.abspath(__file__)), "rev-parse", "--git-common-dir"],
                         capture_output=True, text=True, check=True).stdout.strip()
    return os.path.join(os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), git)), "heavy-queue")


STATE = state_dir()
TICKETS = os.path.join(STATE, "waiting")
DOOR, SLOT = os.path.join(STATE, "door.lock"), os.path.join(STATE, "slot.lock")
HOLDER, LOG = os.path.join(STATE, "running.json"), os.path.join(STATE, "log.txt")
QUIET_IDLE = 75.0      # % CPU idle that counts as quiet
QUIET_WAIT = 180       # s


def say(text):
    print("[queue] " + text, file=sys.stderr, flush=True)


def mins(s):
    return "%d s" % s if s < 90 else "%.1f min" % (s / 60)


def opened(path):
    return os.open(path, os.O_RDWR | os.O_CREAT, 0o600)


def try_lock(fd):
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except BlockingIOError:
        return False


class Door:
    """Held for an instant, so that joining and reading the line never overlap."""
    def __enter__(self):
        self.fd = opened(DOOR)
        fcntl.flock(self.fd, fcntl.LOCK_EX)

    def __exit__(self, *_):
        os.close(self.fd)


def line(own=None):
    """Live tickets, oldest first. Call inside Door. A ticket nobody holds is a dead waiter's."""
    live = []
    for name in sorted(os.listdir(TICKETS)):
        path = os.path.join(TICKETS, name)
        if name != own:
            fd = opened(path)
            dead = try_lock(fd)
            if dead:
                os.unlink(path)
            os.close(fd)
            if dead:
                continue
        with open(path) as f:
            live.append((name, json.loads(f.read())))
    return live


def running():
    """The current run's record, or None if the slot is free. Call inside Door."""
    fd = opened(SLOT)
    free = try_lock(fd)
    os.close(fd)
    if free:
        return None
    try:
        with open(HOLDER) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"label": "unknown", "pid": 0, "since": time.time(), "folder": "?", "timed": False}


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def describe(r):
    return "%s (%s%s)" % (r["label"], r["folder"], ", timed" if r["timed"] else "")


def idle():
    """% of the processor idle over 2 s, or None where it isn't measured."""
    if sys.platform != "darwin":
        return None
    out = subprocess.run(["/usr/bin/top", "-l", "2", "-n", "0", "-s", "2"],
                         capture_output=True, text=True).stdout
    found = re.findall(r"([\d.]+)% idle", out)
    return float(found[-1]) if found else 0.0


def log(text):
    with open(LOG, "a") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + text + "\n")


def descendants(pid):
    kids = {}
    for row in subprocess.run(["/bin/ps", "-axo", "pid=,ppid="], capture_output=True, text=True).stdout.splitlines():
        p, pp = map(int, row.split())
        kids.setdefault(pp, []).append(p)
    out, todo = [], [pid]
    while todo:
        for k in kids.get(todo.pop(), []):
            out.append(k)
            todo.append(k)
    return out


def stop(child):
    """Stops the run this process started, and what that run started."""
    pids = [child.pid] + descendants(child.pid)
    for sig in (signal.SIGTERM, signal.SIGKILL):
        pids = [p for p in pids if alive(p)]
        for p in pids:
            try:
                os.kill(p, sig)
            except ProcessLookupError:
                pass
        end = time.time() + 5
        while time.time() < end and any(alive(p) for p in pids):
            child.poll()
            time.sleep(0.05)


class Stopped(Exception):
    """This process was told to stop; args[0] is the signal."""


def on_signal(sig, _):
    for s in STOPS:
        signal.signal(s, signal.SIG_IGN)
    raise Stopped(sig)


STOPS = (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)


def run(cmd, label, timed):
    if os.environ.get("QUEUE_HELD") == STATE:   # already inside a turn: don't wait for ourselves
        os.execvp(cmd[0], cmd)
    me = {"label": label, "pid": os.getpid(), "folder": os.path.basename(os.getcwd()),
          "timed": timed, "since": time.time()}
    parent, asked = os.getppid(), time.time()
    for s in STOPS:
        signal.signal(s, on_signal)

    with Door():
        name = "%020d-%d" % (time.time_ns(), os.getpid())
        ticket = opened(os.path.join(TICKETS, name))
        try_lock(ticket)
        os.write(ticket, json.dumps(me).encode())
    slot, told = opened(SLOT), None
    while True:
        with Door():
            queue = line(name)
            mine = [n for n, _ in queue].index(name)
            if mine == 0 and try_lock(slot):
                me["since"] = time.time()
                with open(HOLDER, "w") as f:
                    json.dump(me, f)
                os.unlink(os.path.join(TICKETS, name))
                os.close(ticket)
                break
            now = running()
        state = (now and now["pid"], mine)
        if state != told:
            told = state
            say("waiting: %s is running, %d ahead in line" % (describe(now) if now else "nothing", mine))
        if parent != 1 and os.getppid() == 1:
            say("the session that asked is gone; leaving the line")
            sys.exit(1)
        time.sleep(min(1, max(0.05, (time.time() - asked) / 10)))   # often at first, then once a second

    waited, note = time.time() - asked, ""
    if timed:
        say("my turn; waiting for the machine to go quiet, %s at most" % mins(QUIET_WAIT))
        begin, free = time.time(), idle()
        while free is not None and free < QUIET_IDLE and time.time() - begin < QUIET_WAIT:
            time.sleep(3)
            free = idle()
        if free is None:
            note = ", idle time not checked on this system"
        else:
            note = ", machine %.0f%% idle%s" % (free, "" if free >= QUIET_IDLE else " (NOT QUIET)")
            if free < QUIET_IDLE:
                say("the machine is NOT quiet: treat limits in ms as unproven, and say so")
    say("started %s after waiting %s%s" % (describe(me), mins(waited), note))
    begin = time.time()
    # The run inherits the slot, so if this wrapper is killed outright the turn still lasts until the run ends.
    child = subprocess.Popen(cmd, pass_fds=(slot,), env=dict(os.environ, QUEUE_HELD=STATE))
    try:
        code = child.wait()
    except Stopped:
        say("stopping the run")
        stop(child)
        log("STOPPED  %s" % describe(me))
        raise
    took = time.time() - begin
    log("%-8s %s  waited %s, ran %s%s" % ("ok" if code == 0 else "exit %d" % code, describe(me), mins(waited), mins(took), note))
    say("finished %s in %s, exit code %d" % (describe(me), mins(took), code))
    sys.exit(code if code >= 0 else 128 - code)


def status():
    with Door():
        now, queue = running(), line()
    if now:
        left = "" if alive(now["pid"]) else "  <- its wrapper is gone, but something it started still runs"
        print("running: %s for %s, pid %d%s" % (describe(now), mins(time.time() - now["since"]), now["pid"], left))
    else:
        print("running: nothing")
    for i, (_, r) in enumerate(queue, 1):
        print("  %d. %s, waiting %s" % (i, describe(r), mins(time.time() - r["since"])))
    if not queue:
        print("waiting: nobody")


def main():
    os.makedirs(TICKETS, exist_ok=True)
    args = sys.argv[1:]
    if args == ["status"]:
        return status()
    if args == ["log"]:
        if os.path.exists(LOG):
            with open(LOG) as f:
                print("".join(f.readlines()[-30:]), end="")
        return
    timed, label = False, None
    while args and args[0] != "--":
        a = args.pop(0)
        if a == "--timed":
            timed = True
        elif a == "--label" and args:
            label = args.pop(0)
        else:
            sys.exit(__doc__)
    if len(args) < 2 or not label:
        sys.exit(__doc__)
    try:
        run(args[1:], label, timed)
    except Stopped as e:
        sys.exit(128 + e.args[0])


main()
