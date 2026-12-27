"""Render the launch graphic from the unmodified emulator screenshots."""
from pathlib import Path
from base64 import b64encode
import subprocess

root = Path(__file__).parent
svg = ['''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630">
<rect width="1200" height="630" fill="#10221e"/>
<g font-family="Helvetica Neue, Helvetica, sans-serif">
<g fill="#93e9c4" font-size="26" font-weight="bold" letter-spacing="4">
<rect x="58" y="53" width="39" height="29" rx="5" stroke="#93e9c4" stroke-width="3" fill="none"/>
<rect x="67" y="62" width="39" height="29" rx="5" fill="#93e9c4"/>
<text x="128" y="86">RECALL</text></g>
<g font-size="84" font-weight="bold" fill="#f9f7eb" letter-spacing="-3">
<text x="54" y="213">Flashcards</text>
<text x="54" y="304">for Pebble</text></g>
<g font-size="33" font-weight="bold">
<text x="58" y="392" fill="#93e9c4">Anki .apkg imports</text>
<text x="58" y="440" fill="#f5b598">FSRS-7 spaced repetition</text></g>
<g fill="#bed4cc" font-size="27"><text x="58" y="530">400 sample cards across French,</text>
<text x="58" y="568">Spanish, Italian and world capitals.</text></g>''']
for i,(side,label,color) in enumerate([('question','01   Think','#93e9c4'),('answer','02   Flip &amp; grade','#f5b598')]):
    x=575+310*i
    pic=b64encode((root.parent/'store-assets'/'screens'/f'emery_{i+1}_{side}.png').read_bytes()).decode()
    svg.append(f'''<rect x="{x+38}" y="-30" width="200" height="690" rx="35" fill="#20332e"/>
    <rect x="{x+242}" y="175" width="38" height="45" rx="9" fill="#7d8985"/>
    <rect x="{x+242}" y="259" width="38" height="45" rx="9" fill="#7d8985"/>
    <rect x="{x+242}" y="343" width="38" height="45" rx="9" fill="#7d8985"/>
    <rect x="{x}" y="117" width="272" height="338" rx="46" stroke="#60716b" stroke-width="4" fill="black"/>
    <image x="{x+36}" y="172" width="200" height="228" xlink:href="data:image/png;base64,{pic}"/>
    <text x="{x+136}" y="539" text-anchor="middle" fill="{color}" font-size="24" font-weight="bold">{label}</text>''')
svg.append('</g></svg>')
subprocess.run(['rsvg-convert','-o',str(root/'recall.png')], input=''.join(svg).encode(), check=True)
