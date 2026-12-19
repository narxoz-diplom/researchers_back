"""Runs an R script in the job's folder."""

import os
import shlex
import subprocess

from common import LabError, _

RSCRIPT = shlex.split(os.environ.get('LAB_RSCRIPT', 'Rscript --vanilla'))


def run(path, seconds):
    """(exit code, what it printed)"""
    try:
        done = subprocess.run(
            [*RSCRIPT, path], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=seconds
        )
    except subprocess.TimeoutExpired as error:
        raise LabError(_('R коды бөлінген уақытта аяқталмады.', 'Код R не успел выполниться за отведённое время.')) from error
    return done.returncode, done.stdout.decode('utf-8', 'replace')
