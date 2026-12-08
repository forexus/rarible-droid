"""Render the Rariman promo frames and game card from the real game (capture mode).

Usage: python3 capture-promo.py <game-url> <out-dir> [first-frame]
first-frame: simulate earlier frames without saving them (re-render only the tail).
Then encode with ffmpeg (see build-media.sh).
"""
import asyncio
import sys
from playwright.async_api import async_playwright

URL = sys.argv[1] + "?capture=1"
OUT = sys.argv[2]
FIRST = int(sys.argv[3]) if len(sys.argv) > 3 else 0
FPS = 30

TITLE = """
(()=>{const s=document.createElement('style');s.textContent=`
#promo-title{position:fixed;inset:0;z-index:99;display:flex;flex-direction:column;justify-content:center;padding-left:7%;
 background:linear-gradient(90deg,#060809f0,#06080999 45%,transparent 75%);opacity:0;font-family:'Inter Display','Inter',sans-serif;color:#f3f4e9}
#promo-title p{margin:0;font:700 15px 'DejaVu Sans Mono',monospace;letter-spacing:5px;color:#f3ff45}
#promo-title h1{margin:18px 0 6px;font:900 150px/0.9 'Inter Display';letter-spacing:-9px;text-shadow:0 0 60px #f3ff4544}
#promo-title h2{margin:0;font:900 46px 'Inter Display';letter-spacing:-2px;color:#f3ff45}
#promo-title span{margin-top:26px;font:600 20px 'Inter';color:#c9d1c0}
#promo-title i{display:inline-block;width:10px;height:10px;border-radius:50%;background:#f3ff45;box-shadow:0 0 14px #f3ff45;margin-right:12px}
.hud,#toast,#feedback{display:none!important}`;document.head.appendChild(s);
const d=document.createElement('div');d.id='promo-title';
d.innerHTML='<p><i></i>RARIBLE ORIGINALS</p><h1>RARIMAN</h1><h2>CLEAR THE GRID.</h2><span>3D maze chase · Now on Rarible Droid</span>';
document.body.appendChild(d);})()
"""


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(
            executable_path="/usr/bin/google-chrome",
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
        )
        page = await b.new_page(viewport={"width": 1280, "height": 720})
        await page.goto(URL)
        await page.wait_for_timeout(2500)
        await page.evaluate(TITLE)
        n = 0

        async def frames(count, per_frame_js=""):
            nonlocal n
            for i in range(count):
                if n < FIRST:
                    await page.evaluate("(i)=>{const r=window.__rariman;" + per_frame_js + ";r.advance(1/30);}", i)
                else:
                    await page.evaluate("(i)=>{const r=window.__rariman;" + per_frame_js + ";r.step(1/30);}", i)
                    await page.screenshot(path=f"{OUT}/f{n:04d}.jpg", type="jpeg", quality=93)
                n += 1

        # Shot 1 — Volt Grid, arcade camera, live play (4 s)
        await page.evaluate("()=>{const r=window.__rariman; r.play(21); r.camera('arcade'); r.advance(4.2); r.view.snapCamera(r.engine);}")
        await frames(4 * FPS)

        # Shot 2 — Hallow Night, chase camera through the storm (4 s)
        await page.evaluate("()=>{const r=window.__rariman; r.setLevel(2); r.engine.phase='play'; r.camera('chase'); r.advance(3.5); r.view.snapCamera(r.engine); r.view.strikeLightning(false);}")
        await frames(4 * FPS, "if(i===38||i===92) r.view.strikeLightning(i===92)")

        # Shot 3 — Ultraviolet overdrive: bots offline, the droid hunts (2 s) then the title card (2 s)
        await page.evaluate("()=>{const r=window.__rariman; r.setLevel(3); r.engine.phase='play'; r.camera('arcade'); r.advance(5); r.view.snapCamera(r.engine); r.engine.frighten(); r.engine.frightTime=9;}")
        await frames(2 * FPS)
        await frames(
            2 * FPS,
            "r.view.attract=true; document.getElementById('promo-title').style.opacity=Math.min(1,i/14)",
        )

        # Game card — chase view in overdrive with the title
        await page.evaluate("()=>{const r=window.__rariman; r.view.attract=false; r.setLevel(2); r.engine.phase='play'; r.camera('arcade'); r.advance(6); r.engine.frighten(); r.engine.frightTime=9; r.advance(0.7); r.view.snapCamera(r.engine); document.getElementById('promo-title').style.opacity=1; r.step(1/30);}")
        await page.screenshot(path=f"{OUT}/game-card.jpg", type="jpeg", quality=92)
        await page.evaluate("()=>{document.getElementById('promo-title').style.opacity=0; window.__rariman.step(1/30);}")
        await page.screenshot(path=f"{OUT}/key-art-clean.jpg", type="jpeg", quality=92)
        print("frames", n)
        await b.close()


asyncio.run(main())
