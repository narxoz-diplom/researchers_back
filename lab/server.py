"""Takes jobs from the API over the internal network and runs each one apart from the others."""

import json
import os
import queue
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import sandbox  # noqa: E402

PORT = int(os.environ.get('LAB_PORT', 8000))
JOBS = int(os.environ.get('LAB_JOBS', 2))
MEMORY = int(os.environ.get('LAB_JOB_MEMORY_MB', 1000))
# Not tempfile.gettempdir() when LAB_FOLDER is set: the container's disk is read-only and has no such folder.
FOLDER = os.environ.get('LAB_FOLDER') or tempfile.gettempdir()
MAX_REQUEST, MAX_ANSWER, MAX_SECONDS = 80 << 20, 60 << 20, 300
APART = os.name == 'posix' and os.geteuid() == 0  # only a developer's computer runs without it
PASS = ('LAB_RSCRIPT', 'LAB_OPEN', 'SYSTEMROOT', 'PYTHONUTF8') if not APART else ()

slots = queue.Queue()
for _number in range(JOBS):
    slots.put(20001 + _number)


def environment(folder):
    out = {name: folder for name in ('HOME', 'TMPDIR', 'TEMP', 'TMP')}
    out |= {name: '1' for name in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS', 'LOKY_MAX_CPU_COUNT')}
    out |= {'PATH': os.environ['PATH'], 'LANG': 'C.UTF-8', 'LC_ALL': 'C.UTF-8', 'MPLCONFIGDIR': f'{folder}/.mpl'}
    return out | {name: os.environ[name] for name in PASS if name in os.environ}


SWEEP = """
import os, shutil, sys
os.chmod(sys.argv[1], 0o700)
for top in (sys.argv[1], '/dev/shm'):
    for entry in os.scandir(top):
        if entry.stat(follow_symlinks=False).st_uid != os.getuid(): continue
        if entry.is_dir(follow_symlinks=False):
            closed = [entry.path]
            while closed:
                path = closed.pop()
                os.chmod(path, 0o700)
                closed += [e.path for e in os.scandir(path) if e.is_dir(follow_symlinks=False)]
            shutil.rmtree(entry.path, True)
        else: os.unlink(entry.path)
"""


def act_as(user, code, *arguments):
    subprocess.run(
        [sys.executable, '-I', '-c', code, *arguments], cwd='/', user=user, group=user, extra_groups=[],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60, check=False,
    )


def running(user):
    found = []
    for pid in filter(str.isdigit, os.listdir('/proc')):
        try:
            with open(f'/proc/{pid}/status', encoding='utf-8', errors='replace') as file:
                facts = dict(line.split(':', 1) for line in file if ':' in line)
        except OSError:
            continue  # it has just ended
        if str(user) in facts.get('Uid', '').split() and facts['State'].split()[0] not in 'ZX':
            found.append(int(pid))
    return found


def end(user):
    """Ends every process of the job. Done as root, which the job's own processes cannot stop."""
    for attempt in range(100):
        left = running(user)
        if not left:
            return
        for pid in left:
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        if attempt > 2:  # they multiply faster than they are found: this call takes all of them at once
            act_as(user, 'import os; os.kill(-1, 9)')
        time.sleep(0.01)
    print('a job could not be ended, restarting', flush=True)
    os._exit(1)


def sweep(user):
    """Nothing of the job may stay for the next one. Its files are removed with its own rights, not root's."""
    end(user)
    act_as(user, SWEEP, f'{FOLDER}/{user}')


def run(body, seconds, wait):
    try:
        user = slots.get(timeout=wait)
    except queue.Empty:
        return 503, {'ok': False, 'code': 'busy'}
    folder = f'{FOLDER}/{user}' if APART else tempfile.mkdtemp(dir=FOLDER)
    options = {}
    if APART:
        options = {'user': user, 'group': user, 'extra_groups': [], 'start_new_session': True, 'umask': 0o077}
        options['preexec_fn'] = sandbox.limit(seconds, MEMORY)
    try:
        process = subprocess.Popen(
            [sys.executable, '-I', '-B', '-X', 'utf8', f'{HERE}/job.py'], cwd='/' if APART else folder, env=environment(folder),
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **options,
        )
        # A process the job started may keep the pipe open, so all of them are ended.
        expired = threading.Event()

        def stop():
            expired.set()
            end(user) if APART else process.kill()

        late = threading.Timer(seconds, stop)
        late.start()
        told = []
        reader = threading.Thread(target=lambda: told.append(process.stderr.read(4000)), daemon=True)
        reader.start()
        threading.Thread(target=feed, args=(process, body), daemon=True).start()
        answer = process.stdout.read(MAX_ANSWER + 1)
        late.cancel()
        process.kill()
        process.wait()
        late.join()  # the next job gets this user, so nothing may still be ending its processes
        if expired.is_set():
            return 200, {'ok': False, 'code': 'timeout'}
        if len(answer) > MAX_ANSWER:
            return 200, {'ok': False, 'code': 'large'}
        try:
            return 200, json.loads(answer)
        except ValueError:
            # The log names the failure, never the data.
            reader.join(1)
            last = (told[0] if told else b'').decode('utf-8', 'replace').strip().splitlines()[-1:]
            print('job failed', process.returncode, last[0][:120] if last and 'Error' in last[0] else '', flush=True)
            return 200, {'ok': False, 'code': 'failed'}
    finally:
        try:
            if APART:
                sweep(user)
            else:
                shutil.rmtree(folder, ignore_errors=True)
        finally:
            slots.put(user)


def feed(process, body):
    try:
        process.stdin.write(body)
        process.stdin.close()
    except OSError:
        pass


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    timeout = 120

    def answer(self, status, value):
        raw = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        self.answer(200 if self.path == '/health' else 404, {'ok': self.path == '/health'})

    def do_POST(self):
        size = int(self.headers.get('Content-Length') or 0)
        if self.path != '/run' or not 0 < size <= MAX_REQUEST:
            self.close_connection = True
            return self.answer(400, {'ok': False, 'code': 'request'})
        body = self.rfile.read(size)
        seconds, wait = int(self.headers.get('X-Seconds') or 60), int(self.headers.get('X-Wait') or 60)
        self.answer(*run(body, min(MAX_SECONDS, max(5, seconds)), min(150, max(1, wait))))

    def log_message(self, *_args):
        pass


def main():
    if APART:
        for user in list(slots.queue):
            os.makedirs(f'{FOLDER}/{user}', 0o700, exist_ok=True)
            os.chown(f'{FOLDER}/{user}', user, user)
    ThreadingHTTPServer(('0.0.0.0' if APART else '127.0.0.1', PORT), Handler).serve_forever()


if __name__ == '__main__':
    main()
