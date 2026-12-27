"""The server as the API sees it, and what a hostile job can reach."""

import base64
import json
import os
import subprocess
import sys
import threading
import time
import urllib.request

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
LINUX = sys.platform == 'linux'
PORT = 8951
CSV = base64.b64encode(b'x,y,g\n' + b''.join(f'{i},{i * 2 + i % 3},{"ab"[i % 2]}\n'.encode() for i in range(30))).decode()


@pytest.fixture(scope='module', autouse=True)
def server(tmp_path_factory):
    folder = tmp_path_factory.mktemp('jobs')
    if LINUX:
        for path in (folder, *folder.parents):
            if str(path) != '/':
                path.chmod(path.stat().st_mode | 0o055)
    env = {**os.environ, 'LAB_PORT': str(PORT), 'LAB_FOLDER': str(folder), 'LAB_OPEN': '1'}
    process = subprocess.Popen([sys.executable, '-I', os.path.join(HERE, '..', 'server.py')], env=env)
    for _attempt in range(100):
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{PORT}/health')
            break
        except OSError:
            time.sleep(0.1)
    yield folder
    process.terminate()


def call(kind, seconds=90, **params):
    body = {'kind': kind, 'file': CSV, 'suffix': 'csv', 'lang': 'kk', 'seconds': seconds - 5, 'params': params}
    request = urllib.request.Request(f'http://127.0.0.1:{PORT}/run', json.dumps(body).encode(), {'X-Seconds': str(seconds)})
    return json.loads(urllib.request.urlopen(request, timeout=seconds + 60).read())


def python(code, seconds=90):
    return call('run', seconds, language='python', code=code)


def test_analysis_and_reports():
    assert call('inspect')['result']['rows'] == 30
    done = call('analysis', analysis='correlation', columns=['x', 'y'])
    assert done['ok'] and done['result']['charts'][0]['png']
    for kind, start in (('docx', b'PK'), ('xlsx', b'PK')):
        out = call('report', format=kind, project={'title': '=1+1 зерттеу'}, results=[done['result']])
        assert base64.b64decode(out['result']['file']).startswith(start)
    assert call('analysis', analysis='nothing')['message']


def test_python_code():
    out = python('print(len(df))\nplt.plot(df.x)\nimport plotly.express as px\npx.line(df, x="x", y="y").show()\ndf.describe()')['result']
    assert out['output'].startswith('30') and not out['failed'] and out['tables']
    assert {'png', 'plotly'} <= {k for c in out['charts'] for k in c}
    out = python('a = 1\nraise ValueError("қате")')['result']
    assert 'line 2' in out['failed'] and 'қате' in out['failed'] and 'usercode' not in out['failed']


def test_r_code():
    out = call('run', language='r', code='m <- lm(y ~ x, df)\nprint(coef(m))' + ('\nplot(df$x, df$y)' if LINUX else ''))['result']
    assert 'Intercept' in out['output'] and not out['failed']
    assert len(out['charts']) == (1 if LINUX else 0)
    assert call('run', language='r', code='stop("қате")')['result']['failed']


def test_a_job_that_never_ends():
    started = time.time()
    assert python('while True: pass', 8)['code'] == 'timeout'
    assert time.time() - started < 20
    assert python('1 + 1')['result']['output'] == '2\n'


def test_starts_on_a_read_only_disk():
    # In the container only LAB_FOLDER is writable, so nothing may look for a temporary folder at start.
    code = (
        'import sys, tempfile\n'
        'def nowhere(*_args): raise SystemExit("looked for a temporary folder")\n'
        'tempfile.gettempdir = tempfile.mkdtemp = nowhere\n'
        f'sys.path.insert(0, {os.path.join(HERE, "..")!r})\n'
        'import server\n'
        'print(server.FOLDER)'
    )
    out = subprocess.run([sys.executable, '-I', '-c', code], env={**os.environ, 'LAB_FOLDER': '/jobs'}, capture_output=True, text=True)
    assert out.returncode == 0 and out.stdout.strip() == '/jobs', out.stderr


linux = pytest.mark.skipif(not LINUX, reason='the sandbox is the Linux kernel’s')


@linux
def test_no_network():
    for code in (
        'import socket; socket.socket()',
        'import socket; socket.socket(socket.AF_INET6, socket.SOCK_DGRAM)',
        'import subprocess, sys; subprocess.run([sys.executable, "-c", "import socket; socket.socket()"], check=True)',
    ):
        assert 'Error' in python(code)['result']['failed'], code
    assert call('run', language='r', code='readLines(url("http://127.0.0.1:8951/health"))')['result']['failed']


@linux
def test_no_way_to_others(server):
    assert os.geteuid() == 0, 'run the tests as root, as the server runs'
    seen = python('import os; print(os.getuid(), os.getgroups(), os.listdir(os.environ["HOME"]), sorted(os.environ))')['result']['output']
    assert seen.startswith('2000') and 'LAB_PORT' not in seen
    for code in (
        'open("/lab/job.py", "a")',
        'open("/proc/1/environ").read()',
        f'import os\n[os.listdir(p) for p in ("{server}/20001", "{server}/20002")]',
        'import os; os.setuid(0)',
        'import os; os.kill(1, 9)',
    ):
        assert python(code)['result']['failed'], code


@linux
def test_limits():
    assert 'MemoryError' in json.dumps(python('x = np.ones(400_000_000)\nx.sum()'), ensure_ascii=False)
    big = python('f = open("big", "wb")\nfor _ in range(100): f.write(b"0" * (1 << 20))\nf.flush()')
    assert not big['ok'] or big['result']['failed']


@linux
def test_nothing_is_left(server):
    leave = (
        'import os, time\nopen("secret.txt", "w").write("x"); open("/dev/shm/secret", "w").write("x")\n'
        'os.makedirs("deep/er"); os.chmod("deep", 0)\n'
        'if os.fork() == 0:\n os.setsid()\n time.sleep(600)\n'
    )
    threads = [threading.Thread(target=python, args=(leave, 12)) for _number in range(2)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    owned = subprocess.run(['find', str(server), '/dev/shm', '-mindepth', '1', '-uid', '+20000', '-not', '-name', '2000?'], capture_output=True, text=True).stdout
    assert owned == ''
    assert nobody_left()
    assert python('1 + 1')['ok']


def nobody_left():
    import server as code

    return not code.running(20001) and not code.running(20002)


@linux
def test_a_job_that_fights_back():
    for code in (
        'import os\nif os.fork() == 0:\n while True:\n  try: os.kill(-1, 9)\n  except OSError: pass\n',
        'import os\nwhile True:\n try: os.fork()\n except OSError: pass\n',
    ):
        assert not python(code, 10)['ok']
        assert nobody_left()
        assert python('1 + 1')['result']['output'] == '2\n'
