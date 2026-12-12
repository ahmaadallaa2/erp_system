import shutil
import tempfile
from unittest import mock


class TempDatasetsMixin:
    """Send dataset outputs to a temporary folder (WETHAQ_DATASETS_DIR) for the whole test class."""

    @classmethod
    def setUpClass(cls):
        cls._datasets_dir = tempfile.mkdtemp(prefix="wethaq-datasets-")
        cls._env = mock.patch.dict("os.environ", {"WETHAQ_DATASETS_DIR": cls._datasets_dir})
        cls._env.start()
        super().setUpClass()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        cls._env.stop()
        shutil.rmtree(cls._datasets_dir, ignore_errors=True)
