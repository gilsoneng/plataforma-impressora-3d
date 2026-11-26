import os
import sys

os.environ.setdefault("SLICER_SHARED_SECRET", "segredo-de-teste")
os.environ.setdefault("ALLOWED_DOWNLOAD_PREFIX", "")
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
