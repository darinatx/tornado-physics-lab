#!/usr/bin/env python3
"""Heavy runs take turns on this machine, across all worktrees (Spec 18, Taking turns).

  npm run queue -- [--timed] --label "BL-053 LAB-10" -- <command> [args...]
  npm run queue -- status      who is running, who is waiting
  npm run queue -- log         the last 30 runs

First come, first served, two at once; two full test suites never go together. --timed runs alone
and waits (up to 3 minutes) for the machine to go quiet first. The command's output and exit code
pass through. The lock belongs to the process, so a crashed or stopped run frees its turn by itself.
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
DOOR, LOG = os.path.join(STATE, "door.lock"), os.path.join(STATE, "log.txt")
# The two places on the machine, each a lock and a note of who holds it. A timed run takes both.
SLOTS = [(os.path.join(STATE, "slot.lock"), os.path.join(STATE, "running.json")),
         (os.path.join(STATE, "slot2.lock"), os.path.join(STATE, "running2.json"))]
SUITE = re.compile(r"\bnpm (?:run )?(?:-\S+ )*(?:verify|test)(?::fast)?(?:\s|$)")   # a full suite takes every core
QUIET_IDLE = 75.0      # % CPU idle that counts as quiet
QUIET_WAIT = float(os.environ.get("QUEUE_QUIET_WAIT", 180))   # s; 0 (the tests): don't check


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
    """Records of the runs that have the machine: none, one or two. Call inside Door."""
    now = {}
    for lock, holder in SLOTS:
        fd = opened(lock)
        free = try_lock(fd)
        os.close(fd)
        if free:
            continue
        try:
            with open(holder) as f:
                r = json.load(f)
        except (OSError, ValueError):
            r = {"label": "unknown", "pid": 0, "since": time.time(), "folder": "?", "timed": False}
        now[r["pid"]] = r
    return sorted(now.values(), key=lambda r: r["since"])


def take(me, slots):
    """Takes this run's place, or both for a timed one, if it may start now. Call inside Door, first in line."""
    now = running()
    if any(r["timed"] or me["timed"] or (r.get("suite") and me["suite"]) for r in now):
        return []
    got = [i for i, fd in enumerate(slots) if try_lock(fd)]
    need = len(slots) if me["timed"] else 1
    keep = got[:need] if len(got) >= need else []
    for i in got:
        if i not in keep:
            fcntl.flock(slots[i], fcntl.LOCK_UN)
    me["since"] = time.time()
    for i in keep:
        with open(SLOTS[i][1], "w") as f:
            json.dump(me, f)
    return keep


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
          "timed": timed, "suite": bool(SUITE.search(" ".join(cmd))), "since": time.time()}
    parent, asked = os.getppid(), time.time()
    for s in STOPS:
        signal.signal(s, on_signal)

    with Door():
        name = "%020d-%d" % (time.time_ns(), os.getpid())
        ticket = opened(os.path.join(TICKETS, name))
        try_lock(ticket)
        os.write(ticket, json.dumps(me).encode())
    slots, told = [opened(lock) for lock, _ in SLOTS], None
    while True:
        with Door():
            queue = line(name)
            mine = [n for n, _ in queue].index(name)
            held = take(me, slots) if mine == 0 else []
            if held:
                os.unlink(os.path.join(TICKETS, name))
                os.close(ticket)
                break
            now = running()
        state = ([r["pid"] for r in now], mine)
        if state != told:
            told = state
            say("waiting: running now: %s; %d ahead in line" % (" and ".join(map(describe, now)) or "nothing", mine))
        if parent != 1 and os.getppid() == 1:
            say("the session that asked is gone; leaving the line")
            sys.exit(1)
        time.sleep(min(1, max(0.05, (time.time() - asked) / 10)))   # often at first, then once a second

    waited, note = time.time() - asked, ""
    if timed and QUIET_WAIT:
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
    # The run inherits its place, so if this wrapper is killed outright the turn still lasts until the run ends.
    child = subprocess.Popen(cmd, pass_fds=[slots[i] for i in held], env=dict(os.environ, QUEUE_HELD=STATE))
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
    for r in now:
        left = "" if alive(r["pid"]) else "  <- its wrapper is gone, but something it started still runs"
        print("running: %s for %s, pid %d%s" % (describe(r), mins(time.time() - r["since"]), r["pid"], left))
    if not now:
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
