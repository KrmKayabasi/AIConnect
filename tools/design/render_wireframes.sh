#!/bin/sh
# Render a generator scene JSON or standalone Excalidraw board to PNG.
# Usage: sh tools/design/render_wireframes.sh scene.json output.png
# PYTHON selects an interpreter; WIREFRAME_FONT selects a TrueType font file.
set -eu

if [ "$#" -ne 2 ]; then
    printf 'Usage: sh %s SCENE_JSON OUTPUT_PNG\n' "$0" >&2
    exit 2
fi

if [ -z "${PYTHON:-}" ]; then
    if command -v python3 >/dev/null 2>&1; then
        PYTHON=python3
    else
        PYTHON=python
    fi
fi

exec "$PYTHON" - "$@" <<'PYTHON_RENDERER'
import json
import math
import os
from pathlib import Path
import sys
import tempfile

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    sys.exit('Pillow is required. Install tools/design/requirements.txt with this Python interpreter.')

SCALE = 3  # Supersampling keeps text, curves and diagonal arrows smooth.


def font_path():
    override = os.environ.get('WIREFRAME_FONT')
    if override:
        if not Path(override).is_file():
            raise ValueError(f'WIREFRAME_FONT does not exist: {override}')
        return override
    candidates = [
        '/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf',
        '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
        str(Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts' / 'arial.ttf'),
        '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
        '/usr/share/fonts/TTF/LiberationSans-Regular.ttf',
        '/Library/Fonts/Arial.ttf',
    ]
    for candidate in candidates:
        if Path(candidate).is_file():
            return candidate
    raise ValueError('No supported font found. Install fonts-liberation or set WIREFRAME_FONT to a .ttf file.')


def render(scene_path, output_path):
    scene = json.loads(Path(scene_path).read_text(encoding='utf-8'))
    # Excalidraw sources do not carry explicit board dimensions.
    width, height = scene.get('width', 1600), scene.get('height', 1100)
    image = Image.new('RGB', (width*SCALE, height*SCALE), 'white')
    draw = ImageDraw.Draw(image)
    face, fonts = font_path(), {}
    for e in scene['elements']:
        if e.get('isDeleted', False):
            continue
        kind = e['type']
        x, y = e['x']*SCALE, e['y']*SCALE
        w, h = e['width']*SCALE, e['height']*SCALE
        stroke = e.get('strokeColor', '#23272f')
        weight = max(1, round(e.get('strokeWidth', 1)*SCALE))
        fill = e.get('backgroundColor', 'transparent')
        fill = None if fill == 'transparent' else fill
        if kind == 'text':
            size = round(e['fontSize']*SCALE)
            if size not in fonts:
                fonts[size] = ImageFont.truetype(face, size)
            font = fonts[size]
            for i, line in enumerate(e['text'].split('\n')):
                measured = draw.textlength(line, font=font)
                if measured > w+SCALE:
                    raise ValueError(f'Text overflow in {e["id"]}: {line} ({measured/SCALE:.1f} > {w/SCALE:.1f})')
                tx = x
                if e.get('textAlign') == 'center':
                    tx += (w-measured)/2
                elif e.get('textAlign') == 'right':
                    tx += w-measured
                # Use the font ascender anchor for a consistent baseline even
                # when a line contains only bullets, digits or accented glyphs.
                ty = y+i*size*e.get('lineHeight', 1.25)
                draw.text((tx, ty), line, font=font, fill=stroke, anchor='la')
        elif kind in ('rectangle', 'ellipse'):
            bounds = (x, y, x+w, y+h)
            if kind == 'ellipse':
                draw.ellipse(bounds, fill=fill, outline=stroke, width=weight)
            elif e.get('roundness'):
                draw.rounded_rectangle(bounds, radius=min(8*SCALE, w/4, h/4),
                                       fill=fill, outline=stroke, width=weight)
            else:
                draw.rectangle(bounds, fill=fill, outline=stroke, width=weight)
        elif kind in ('line', 'arrow'):
            points = [(x+p[0]*SCALE, y+p[1]*SCALE) for p in e['points']]
            draw.line(points, fill=stroke, width=weight)
            if kind == 'arrow' and e.get('endArrowhead') == 'arrow':
                ax, ay = points[-2]
                bx, by = points[-1]
                angle = math.atan2(by-ay, bx-ax)
                length, half = 10*SCALE, 4*SCALE
                cx, cy = bx-length*math.cos(angle), by-length*math.sin(angle)
                draw.polygon([(bx, by), (cx-half*math.sin(angle), cy+half*math.cos(angle)),
                              (cx+half*math.sin(angle), cy-half*math.cos(angle))], fill=stroke)
        else:
            raise ValueError(f'Unsupported element type: {kind}')
    image = image.resize((width, height), Image.Resampling.LANCZOS)
    output = Path(output_path)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=output.parent, suffix='.png', delete=False) as stream:
            temporary = Path(stream.name)
            image.save(stream, format='PNG')
        os.replace(temporary, output)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


try:
    render(sys.argv[1], sys.argv[2])
except (OSError, ValueError, KeyError) as error:
    sys.exit(f'Render failed: {error}')
PYTHON_RENDERER
