"""Heart-level MAP must remain distinct from flow and reserve in the export."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cgem_ext.data.generate_dataset import RowSpec, _run_single
from cgem_ext.surrogate.targets import get_target
from cgem_wrapper import _parse_cgem_output


class HlapContractTest(unittest.TestCase):
    def test_heart_level_series_and_minimum(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "fixture.dat"
            # time, G, Geff, reserve, cerebral flow, FOG, FON, BO reserve, HLAP, flags
            # Use native 1 Hz periodic rows. The first one represents 999 ms.
            source.write_text("1 1 1 9 70 3 4 5 92 0 0 0\n2 4 4 6 12 3 4 5 83 0 0 0\n")
            result = _parse_cgem_output(source)
            self.assertEqual(result.hlap_values, [92.0, 83.0])
            self.assertEqual(result.f_con_values, [70.0, 12.0])
            spec = RowSpec("test", "synthetic", "custom", None, 1.0,
                           "none", 0.0, "none", 0.0, 0.0, 0.0, 0.0, 1)
            with patch("cgem_ext.data.generate_dataset.run_cgem_for_profile",
                       return_value=(result, Path(tmp) / "unused")):
                row = _run_single(spec)
        self.assertEqual(row["status"], "ok")
        self.assertEqual(row["hlap_min"], 83.0)
        self.assertEqual(row["f_con_min"], 12.0)
        self.assertEqual(row["f_vis_min"], 3.0)
        self.assertEqual(row["f_bo_min"], 4.0)
        self.assertEqual(row["c_bank_min"], 6.0)
        self.assertEqual(get_target("hlap_min").units, "mmHg")
        self.assertIn("heart-level mean arterial pressure", get_target("hlap_min").description)
