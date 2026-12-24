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

export const planets = [
  { name: 'Lagoon', hue: 192, tilt: -0.4, sky: '#0a706e', texture: 'land' },
  { name: 'Dune', hue: 31, tilt: 0.3, sky: '#9e3753', texture: 'rings' },
  { name: 'Frost', hue: 218, tilt: -0.7, sky: '#385787', texture: 'craters' },
  { name: 'Ember', hue: 2, tilt: 0.83, sky: '#971c42', texture: 'flare' },
  { name: 'Iris', hue: 279, tilt: -0.96, sky: '#6f36a7', texture: 'rings' },
  { name: 'Jade', hue: 146, tilt: 0.6, sky: '#116159', texture: 'twins' },
  { name: 'Rose', hue: 329, tilt: 0.23, sky: '#903778', texture: 'craters' },
  { name: 'Eclipse', hue: 245, tilt: -0.6, sky: '#3435ac', texture: 'eclipse' },
  { name: 'Tide', hue: 202, tilt: -0.14, sky: '#3342a9', texture: 'rings' },
] as const;
export function paintSky(canvas: HTMLCanvasElement, handle: string, choice = 'Default') {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.setTransform(canvas.width / 1080, 0, 0, canvas.height / 540, 0, 0);
  const preset = planets.find((p) => p.name === choice);
  const texture = preset?.texture ?? 'rings';
  const random = starsFor(preset?.name ?? handle);
  const hue = preset?.hue ?? Math.floor(176 + random() * 145);
  const sky = c.createRadialGradient(844, 196, 0, 735, 280, 665);
  sky.addColorStop(0, `hsl(${hue} 90% 63%)`);
  sky.addColorStop(0.42, preset?.sky ?? '#373aaf');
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
  c.rotate(preset?.tilt ?? -0.55 + random() * 0.82);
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
  if (texture === 'rings') rings(false);
  if (texture === 'flare' || texture === 'eclipse') {
    c.save();
    c.shadowColor = texture === 'flare' ? '#ffb51e' : '#ffe5d4';
    c.shadowBlur = 42;
    c.fillStyle = '#fff2c0';
    c.beginPath();
    c.arc(0, 0, 132, 0, tau);
    c.fill();
    c.restore();
  }
  c.save();
  sphere(c, texture === 'rings' ? 122 : 142, hue);
  c.clip();
  if (texture === 'land') {
    c.fillStyle = '#5dddafac';
    for (let i = 0; i < 9; i++) {
      const x = random() * 280 - 140,
        y = random() * 290 - 145;
      c.beginPath();
      for (let j = 0; j < 26; j++) {
        const r = 14 + random() * 36;
        c.lineTo(x + r * Math.cos((j * tau) / 26), y + 1.5 * r * Math.sin((j * tau) / 26));
      }
      c.closePath();
      c.fill();
    }
  } else if (texture === 'craters') {
    for (let i = 0; i < 38; i++) {
      const x = random() * 280 - 140,
        y = random() * 280 - 140,
        r = 4 + random() * 18;
      c.fillStyle = '#ffffff52';
      c.beginPath();
      c.arc(x, y + 3, r, 0, tau);
      c.fill();
      c.fillStyle = '#20073552';
      c.beginPath();
      c.arc(x, y, r, 0, tau);
      c.fill();
    }
  } else if (texture === 'eclipse') {
    c.fillStyle = '#0b0d2b';
    c.beginPath();
    c.arc(9, 8, 142, 0, tau);
    c.fill();
  } else
    for (let i = 0; i < 15; i++) {
      c.beginPath();
      c.ellipse(0, -135, 180, 50 + i * 14, 0, 0, Math.PI);
      c.strokeStyle = i % 2 ? '#ffffff20' : '#1f064228';
      c.lineWidth = 2 + random() * 15;
      c.stroke();
    }
  c.restore();
  if (texture === 'rings') rings(true);
  if (texture === 'twins') {
    c.save();
    c.translate(-96, 120);
    sphere(c, 75, 279);
    c.restore();
  }
  for (const side of [-1, 1]) {
    c.save();
    c.translate(side * (144 + 28 * random()), -side * (87 + random() * 48));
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

export function paintPass(
  canvas: HTMLCanvasElement,
  qr: HTMLCanvasElement,
  name: string,
  handle: string,
  tags: string[],
) {
  const c = canvas.getContext('2d');
  if (!c) return;
  const bg = c.createLinearGradient(0, 0, 1080, 540);
  bg.addColorStop(0, '#171f54');
  bg.addColorStop(0.6, '#101139');
  bg.addColorStop(1, '#4a419f');
  c.fillStyle = bg;
  c.fillRect(0, 0, 1080, 540);
  c.strokeStyle = '#adaeff49';
  c.lineWidth = 1.5;
  for (let i = 0; i < 24; i++) {
    c.beginPath();
    c.ellipse(970, 490, 420 + i * 14, 95 + i * 9, -0.65, 0, 2 * Math.PI);
    c.stroke();
  }
  const strip = c.createLinearGradient(0, 0, 1080, 0);
  strip.addColorStop(0, '#81f3d8');
  strip.addColorStop(0.48, '#ab96ff');
  strip.addColorStop(1, '#ffcbbc');
  c.fillStyle = strip;
  c.fillRect(0, 0, 1080, 13);
  c.font = 'bold 29px Arial';
  c.fillText('AI Connect   /   MEMBER', 58, 93);
  c.fillStyle = '#fff';
  c.font = 'bold 55px Arial';
  c.fillText(name, 58, 240, 548);
  c.fillStyle = '#c6d7ff';
  c.font = '32px Arial';
  c.fillText('@' + handle, 58, 300, 548);
  c.fillStyle = '#fcfcff';
  c.font = '26px Arial';
  c.fillText(
    tags
      .slice(0, 3)
      .map((t) => '#' + t)
      .join('   '),
    58,
    384,
    550,
  );
  c.fillStyle = strip;
  c.font = 'bold 22px Arial';
  c.fillText('SCAN TO OPEN PROFILE    →', 58, 475);
  c.fillStyle = 'white';
  c.beginPath();
  c.roundRect(650, 80, 380, 380, 30);
  c.fill();
  c.imageSmoothingEnabled = false;
  c.drawImage(qr, 660, 90, 360, 360);
}
