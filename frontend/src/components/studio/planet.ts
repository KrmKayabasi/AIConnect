// A member's handle seeds the palette, orbit, moons and stars. The preview
// and the exported card share the same local artwork, with no external images.
type Brush = CanvasRenderingContext2D;
const tau = Math.PI * 2;
function starsFor(handle: string) {
  let seed = 17;
  for (const c of handle.toLowerCase()) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function sphere(c: Brush, r: number, hue: number) {
  const light = c.createRadialGradient(-r * 0.43, -r * 0.64, 0, 0, 0, r);
  light.addColorStop(0, '#fff4da');
  light.addColorStop(0.19, `hsl(${hue - 30} 100% 86%)`);
  light.addColorStop(0.48, `hsl(${hue} 96% 68%)`);
  light.addColorStop(0.86, `hsl(${hue + 23} 76% 27%)`);
  light.addColorStop(0.99, `hsl(${hue + 30} 74% 18%)`);
  light.addColorStop(1, '#cce4ff');
  c.fillStyle = light;
  c.beginPath();
  c.arc(0, 0, r, 0, tau);
  c.fill();
}

export function paintSky(canvas: HTMLCanvasElement, handle: string) {
  const c = canvas.getContext('2d');
  if (!c) return;
  const random = starsFor(handle);
  const hue = Math.floor(176 + random() * 145);
  const sky = c.createRadialGradient(844, 196, 0, 735, 280, 665);
  sky.addColorStop(0, `hsl(${hue} 90% 63%)`);
  sky.addColorStop(0.42, '#373aaf');
  sky.addColorStop(1, '#0c123f');
  c.fillStyle = sky;
  c.fillRect(0, 0, 1080, 540);
  for (let i = 0; i < 270; i++) {
    const x = random() * 1080,
      y = random() * 540;
    const width = random() * 1.9;
    c.fillStyle = i % 4 ? '#cedaff96' : 'white';
    c.beginPath();
    c.arc(x, y, width, 0, tau);
    c.fill();
    if (i % 29 === 0) {
      c.fillRect(x - 6, y - 0.6, 12, 1.2);
      c.fillRect(x - 0.6, y - 6, 1.2, 12);
    }
  }
  c.save();
  c.translate(814, 270);
  c.rotate(-0.55 + random() * 0.82);
  const orbit = 34 + random() * 27;
  const rings = (front: boolean) => {
    [142, 155, 162, 180, 206, 233].forEach((r, i) => {
      c.beginPath();
      c.ellipse(0, 0, r, (r * orbit) / 200, 0, front ? 0 : Math.PI, front ? Math.PI : tau);
      c.lineWidth = [2, 7, 3, 17, 2, 1][i];
      c.strokeStyle = ['#efefff99', '#fbcb8bcc', '#ffdaec', '#dfdeff9c', '#f7faff', '#acdaff82'][i];
      c.stroke();
    });
  };
  rings(false);
  c.save();
  sphere(c, 122, hue);
  c.clip();
  for (let i = 0; i < 15; i++) {
    c.beginPath();
    c.ellipse(0, -135, 180, 50 + i * 14, 0, 0, Math.PI);
    c.strokeStyle = i % 2 ? '#ffffff20' : '#1f064228';
    c.lineWidth = 2 + random() * 15;
    c.stroke();
  }
  c.restore();
  rings(true);
  for (const side of [-1, 1]) {
    c.save();
    c.translate(side * (143 + 30 * random()), -side * (85 + random() * 62));
    sphere(c, 9 + random() * 17, hue + 100);
    c.restore();
  }
  c.restore();
}
export function labelSky(
  canvas: HTMLCanvasElement,
  name: string,
  handle: string,
  topics: string[],
) {
  const c = canvas.getContext('2d');
  if (!c) return;
  const font = getComputedStyle(canvas).fontFamily;
  c.fillStyle = '#fff';
  c.font = '700 30px ' + font;
  c.fillText('AI Connect', 58, 82);
  let size = 64;
  do {
    c.font = '700 ' + size + 'px ' + font;
    size--;
  } while (c.measureText(name).width > 490 && size > 32);
  const lines = [''];
  for (const char of name) {
    if (c.measureText(lines[lines.length - 1] + char).width > 490) lines.push('');
    lines[lines.length - 1] += char;
  }
  lines
    .slice(0, 3)
    .forEach((line, i) =>
      c.fillText(
        i === 2 && lines.length > 3 ? line + '…' : line,
        58,
        265 + (i - Math.min(2, lines.length - 1) / 2) * 43,
        500,
      ),
    );
  c.fillStyle = '#cad2ff';
  c.font = '500 28px ' + font;
  c.fillText('@' + handle, 58, 347, 500);
  let x = 58;
  c.font = '600 21px ' + font;
  for (const topic of topics.slice(0, 3)) {
    const label = '#' + topic;
    const width = c.measureText(label).width + 37;
    if (x + width > 750) break;
    c.beginPath();
    c.roundRect(x, 433, width, 49, 24);
    c.fillStyle = '#ffffff21';
    c.fill();
    c.fillStyle = '#fff';
    c.fillText(label, x + 18, 465);
    x += width + 12;
  }
}
