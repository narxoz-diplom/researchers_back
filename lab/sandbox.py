"""What a job may not do, enforced by the kernel. The user's code runs under these rules.

Each job has its own user id, folder and limits; it cannot open a network socket, so data cannot leave the server.
"""

import ctypes
import os
import struct
import sys

AF_UNIX = 1
PR_SET_NO_NEW_PRIVS, PR_SET_SECCOMP, SECCOMP_MODE_FILTER = 38, 22, 2
ALLOW, KILL, DENY = 0x7FFF0000, 0x80000000, 0x00050000 | 1  # EPERM
# architecture, then socket(2) and the calls that could get round the rules
MACHINES = {
    'x86_64': (0xC000003E, 41, (101, 155, 161, 165, 166, 272, 308, 321, 323, 425, 426, 427, 428, 429, 430, 442)),
    'aarch64': (0xC00000B7, 198, (117, 41, 51, 40, 39, 97, 268, 280, 282, 425, 426, 427, 428, 429, 430, 442)),
}


def program(machine):
    """Classic BPF: every socket but a local one is refused."""
    arch, socket, others = MACHINES[machine]
    step = lambda code, yes, no, value: struct.pack('HBBI', code, yes, no, value)  # noqa: E731
    load, equal, above, give = 0x20, 0x15, 0x35, 0x06
    out = [step(load, 0, 0, 4), step(equal, 1, 0, arch), step(give, 0, 0, KILL), step(load, 0, 0, 0)]
    out += [step(above, 0, 1, 0x40000000), step(give, 0, 0, KILL)]  # the x32 set of numbers
    for number in others:
        out += [step(equal, 0, 1, number), step(give, 0, 0, DENY)]
    out += [step(equal, 0, 3, socket), step(load, 0, 0, 16), step(equal, 1, 0, AF_UNIX), step(give, 0, 0, DENY)]
    return b''.join([*out, step(give, 0, 0, ALLOW)]), len(out) + 1


def lock():
    """Called by the job itself before it reads anything. Cannot be undone, and children inherit it."""
    if sys.platform != 'linux':
        if os.environ.get('LAB_OPEN') == '1':
            return
        raise SystemExit('the sandbox needs Linux')
    code, size = program(os.uname().machine)
    buffer = ctypes.create_string_buffer(code, len(code))

    class Filter(ctypes.Structure):
        _fields_ = [('len', ctypes.c_ushort), ('filter', ctypes.c_void_p)]

    libc = ctypes.CDLL(None, use_errno=True)
    libc.prctl.argtypes = [ctypes.c_int, *[ctypes.c_ulong] * 4]
    rules = Filter(size, ctypes.addressof(buffer))
    if libc.prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) or libc.prctl(
        PR_SET_SECCOMP, SECCOMP_MODE_FILTER, ctypes.addressof(rules), 0, 0
    ):
        raise SystemExit('the sandbox did not start')


def limit(seconds, megabytes):
    """Runs in the child between fork and exec."""
    import resource

    def apply():
        for name, value in (
            (resource.RLIMIT_CPU, seconds + 5),
            (resource.RLIMIT_DATA, megabytes << 20),
            (resource.RLIMIT_FSIZE, 64 << 20),
            (resource.RLIMIT_NPROC, 64),
            (resource.RLIMIT_NOFILE, 256),
            (resource.RLIMIT_CORE, 0),
        ):
            resource.setrlimit(name, (value, value))

    return apply
