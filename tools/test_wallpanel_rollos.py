import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PRODUCTS = {
    "forma-wpc-autoadhesivo-beige-0-60-3-m.json": "beige",
    "forma-wpc-autoadhesivo-marron-claro-0-60-3-m.json": "marron claro",
    "paneles-wpc-gs-y005d-rollo-wall-panel-autodhesivo-marron.json": "marron oscuro",
    "paneles-wpc-gs-y006d-rollo-wall-panel-autodhesivo-gris-claro.json": "gris claro",
    "paneles-wpc-wpc-9-2-rollo-wall-panel-autodhesivo-gris-oscuro.json": "gris oscuro",
}


class WallPanelRollTests(unittest.TestCase):
    def test_catalog_variants_are_rolls_with_unbranded_presentation_photo(self):
        for filename in PRODUCTS:
            with self.subTest(product=filename):
                product = json.loads((ROOT / "content/products" / filename).read_text(encoding="utf-8"))
                self.assertEqual(product["pricing"]["unit"], "rollo")
                self.assertEqual(product["pricing"]["coverage_m2"], 1.8)
                presentation = next(photo for photo in product["gallery"] if "rollo" in photo["kind"].lower())
                self.assertNotIn("difan", (presentation["src"] + presentation["alt"]).lower())
                self.assertTrue((ROOT / presentation["src"].lstrip("/")).is_file())

    def test_quote_maps_every_wall_panel_colour(self):
        script = (ROOT / "admin/cotizador/cotizador.js").read_text(encoding="utf-8")
        for colour in PRODUCTS.values():
            with self.subTest(colour=colour):
                self.assertIn(f"'{colour}':", script)


if __name__ == "__main__":
    unittest.main()
