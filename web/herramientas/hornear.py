"""Vuelve a dibujar la piedra del mapa. Correrlo si cambian lib/plan.ts o lib/cauces.ts.

    pip install playwright pillow && playwright install chromium
    python herramientas/hornear.py            (desde la carpeta web)

CHROME=/ruta/al/chrome usa un navegador ya instalado.
"""
import base64, io, os, subprocess, tempfile
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent.parent
ANCHO, N, EXTRA = 4096, 8, 2  # azulejos por lado y supermuestreo

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    js = Path(tmp) / "terreno.js"
    subprocess.run(["npx", "-y", "esbuild", "herramientas/terreno.ts", "--bundle", "--format=iife", f"--outfile={js}", "--log-level=error"], cwd=WEB, check=True)
    b = p.chromium.launch(executable_path=os.environ.get("CHROME"), args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    g = b.new_page()
    g.set_default_timeout(0)
    g.add_script_tag(path=str(js))
    alto = round(ANCHO * g.evaluate("proporcion") / N) * N
    w, h = ANCHO // N, alto // N
    img = Image.new("RGB", (ANCHO, alto))
    for y in range(N):
        for x in range(N):
            d = g.evaluate("a => azulejo(...a)", [x / N, y / N, 1 / N, 1 / N, w * EXTRA, h * EXTRA])
            t = Image.open(io.BytesIO(base64.b64decode(d.split(",")[1]))).convert("RGB")
            img.paste(t.resize((w, h), Image.BOX), (x * w, y * h))
    b.close()

for lado, q in ((4096, 72), (2048, 76)):
    r = img if lado == ANCHO else img.resize((lado, round(alto * lado / ANCHO)), Image.LANCZOS)
    f = WEB / "public" / "mapa" / f"piedra-{lado}.webp"
    r.save(f, quality=q, method=6)
    print(f.name, r.size, f.stat().st_size // 1024, "KB")
