"""Deployable entrypoint:  modal deploy modal/deploy.py   (app name: noontide-assets)"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from nt.common import app  # noqa: F401,E402
from nt import concept, finish, mesh, orchestrate, prefetch, reference, sky, textures  # noqa: F401,E402
