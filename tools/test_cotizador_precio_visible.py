import json
import shutil
import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class CotizadorPrecioVisibleTests(unittest.TestCase):
    def test_quote_display_selector_is_saved_per_item(self):
        html = (ROOT / "admin/cotizador/index.html").read_text(encoding="utf-8")
        script = (ROOT / "admin/cotizador/cotizador.js").read_text(encoding="utf-8")
        self.assertIn('id="quoteDisplay"', html)
        self.assertIn("displayMode:$('quoteDisplay').value", script)
        self.assertIn('data-display-mode=', script)
        self.assertIn('line.mode === \'total\'', script)

    @unittest.skipUnless(shutil.which("node"), "Node.js no está disponible")
    def test_engine_selects_unit_area_or_full_presentation_price(self):
        engine = json.dumps(str(ROOT / "admin/cotizador/engine.js"))
        code = (
            f"const e=require({engine});"
            "const p={sale:'Caja',pieceNet:25000,areaNet:19750,coverageUnit:'m\\u00b2'};"
            "const r={net:250000};"
            "process.stdout.write(JSON.stringify(['total','unit','area'].map(m=>e.quotePrice(p,r,m))));"
        )
        completed = subprocess.run(
            ["node", "-e", code], capture_output=True, text=True, encoding="utf-8", check=True
        )
        prices = json.loads(completed.stdout)
        self.assertEqual(prices[:2], [
            {"mode": "total", "net": 250000, "unit": None},
            {"mode": "unit", "net": 25000, "unit": "pieza"},
        ])
        self.assertEqual(prices[2]["mode"], "area")
        self.assertEqual(prices[2]["net"], 19750)
        self.assertEqual([ord(char) for char in prices[2]["unit"]], [109, 178])


if __name__ == "__main__":
    unittest.main()
