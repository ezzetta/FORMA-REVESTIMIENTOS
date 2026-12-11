import json
import shutil
import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class CotizadorMontajeTests(unittest.TestCase):
    def test_manual_mounting_fields_are_part_of_quote(self):
        html = (ROOT / "admin/cotizador/index.html").read_text(encoding="utf-8")
        script = (ROOT / "admin/cotizador/cotizador.js").read_text(encoding="utf-8")
        for field in ["installationLabor", "installationMaterials"]:
            self.assertIn(f'id="{field}"', html)
            self.assertIn(f"'{field}'", script)
        self.assertIn("VitaEngine.quoteTotals", script)
        self.assertIn("Mano de obra de montaje", script)
        self.assertIn("Materiales de montaje", script)

    @unittest.skipUnless(shutil.which("node"), "Node.js no está disponible")
    def test_manual_amounts_add_iva_to_totals(self):
        engine = json.dumps(str(ROOT / "admin/cotizador/engine.js"))
        code = (
            f"const e=require({engine});"
            "const result=e.quoteTotals([{net:1000,gross:1210,tax:210,discountValue:50}],[200,100]);"
            "process.stdout.write(JSON.stringify(result));"
        )
        completed = subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(completed.stdout), {"net": 1300, "gross": 1573, "tax": 273, "discountValue": 50})


if __name__ == "__main__":
    unittest.main()
