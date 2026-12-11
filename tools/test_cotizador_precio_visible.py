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
        self.assertIn('value="exact"', html)
        self.assertIn("displayMode:$('quoteDisplay').value", script)
        self.assertIn('data-display-mode=', script)
        self.assertIn('line.mode === \'total\'', script)
        self.assertIn("price.mode === 'exact'", script)

    @unittest.skipUnless(shutil.which("node"), "Node.js no está disponible")
    def test_engine_selects_unit_area_or_full_presentation_price(self):
        engine = json.dumps(str(ROOT / "admin/cotizador/engine.js"))
        code = (
            f"const e=require({engine});"
            "const p={sale:'Caja',pieceNet:25000,pieceGross:30250,saleNet:250000,saleGross:302500,areaNet:19750,areaGross:23897.5,coverageUnit:'m\\u00b2'};"
            "const r={mode:'area',requested:10,needed:10.5,targetUnit:'m\\u00b2',discount:10,net:500000,gross:605000,tax:105000,discountValue:0};"
            "process.stdout.write(JSON.stringify(['total','unit','area','exact'].map(m=>e.quotePrice(p,r,m))));"
        )
        completed = subprocess.run(
            ["node", "-e", code], capture_output=True, text=True, encoding="utf-8", check=True
        )
        prices = json.loads(completed.stdout)
        self.assertEqual(prices[0], {
            "mode": "total",
            "net": 500000,
            "gross": 605000,
            "tax": 105000,
            "discountValue": 0,
            "unit": None,
        })
        self.assertEqual(prices[1], {"mode": "unit", "net": 25000, "unit": "pieza"})
        self.assertEqual(prices[2]["mode"], "area")
        self.assertEqual(prices[2]["net"], 19750)
        self.assertEqual([ord(char) for char in prices[2]["unit"]], [109, 178])
        self.assertEqual(prices[3], {
            "mode": "exact",
            "netBefore": 207375,
            "net": 186637.5,
            "gross": 225831.38,
            "tax": 39193.88,
            "discountValue": 20737.5,
            "unit": "m\u00b2",
            "quantity": 10.5,
        })

    @unittest.skipUnless(shutil.which("node"), "Node.js no está disponible")
    def test_exact_piece_quote_charges_only_requested_pieces(self):
        engine = json.dumps(str(ROOT / "admin/cotizador/engine.js"))
        code = (
            f"const e=require({engine});"
            "const p={sale:'Caja',pieceNet:25000,pieceGross:30250,saleNet:250000,saleGross:302500};"
            "const r={mode:'piece',requested:3,needed:3,discount:0,net:250000,gross:302500};"
            "process.stdout.write(JSON.stringify(e.quotePrice(p,r,'exact')));"
        )
        completed = subprocess.run(
            ["node", "-e", code], capture_output=True, text=True, encoding="utf-8", check=True
        )
        price = json.loads(completed.stdout)
        self.assertEqual(price["net"], 75000)
        self.assertEqual(price["gross"], 90750)
        self.assertEqual(price["quantity"], 3)


if __name__ == "__main__":
    unittest.main()
