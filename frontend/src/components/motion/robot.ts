import {
  AmbientLight,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  MathUtils,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Draw the animated pixels of the visor independently from the physical shell.
function makeDisplay() {
  const panel = document.createElement('canvas');
  panel.width = 640;
  panel.height = 380;
  const ctx = panel.getContext('2d')!;
  const texture = new CanvasTexture(panel);
  texture.colorSpace = SRGBColorSpace;
  const glass = ctx.createLinearGradient(300, 0, 360, 380);
  glass.addColorStop(0, '#323865');
  glass.addColorStop(0.44, '#101532');
  glass.addColorStop(0.84, '#070c23');
  glass.addColorStop(1, '#222e62');
  let previous = '';
  function draw(blink: number, anger: number, gaze: number, wink: boolean, happy: boolean) {
    const state = [blink, anger, gaze, wink, happy].join('/');
    if (state === previous) return;
    previous = state;
    ctx.fillStyle = glass;
    ctx.fillRect(0, 0, 640, 380);
    ctx.fillStyle = 'rgba(205,227,255,.06)';
    ctx.beginPath();
    ctx.ellipse(100, 0, 420, 100, -0.23, 0, Math.PI * 2);
    ctx.fill();
    const glow = happy ? '#ff91c8' : ['#69ecff', '#ffb278', '#ff826a', '#ff4a54'][anger];
    ctx.shadowBlur = 24;
    ctx.shadowColor = glow;
    ctx.lineCap = 'round';
    ctx.lineWidth = 15;
    ctx.strokeStyle = glow;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(320 + side * 127 + gaze, 178);
      ctx.fillStyle = glow;
      if (happy) {
        ctx.beginPath();
        ctx.moveTo(0, 49);
        ctx.bezierCurveTo(-105, -18, -35, -76, 0, -33);
        ctx.bezierCurveTo(35, -76, 105, -18, 0, 49);
        ctx.fill();
      } else if (blink === 0 || (wink && side > 0)) {
        ctx.beginPath();
        ctx.moveTo(-39, -3);
        ctx.quadraticCurveTo(0, wink ? -41 : 21, 39, -3);
        ctx.stroke();
      } else {
        ctx.save();
        ctx.rotate(-side * anger * 0.14);
        ctx.beginPath();
        const height = (100 - anger * 12) * blink;
        ctx.roundRect(-27, -height / 2, 54, height, 27);
        ctx.fill();
        ctx.restore();
        if (anger) {
          ctx.beginPath();
          ctx.moveTo(-side * 43, -47 + anger * 6);
          ctx.lineTo(side * 45, -60 - anger * 12);
          ctx.stroke();
        }
      }
      ctx.fillStyle = anger ? glow : '#888aff';
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.ellipse(side * 47, 72, 29, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.moveTo(284 + gaze, 237);
    ctx.quadraticCurveTo(320 + gaze, anger ? 225 - anger * 12 : 279, 356 + gaze, 237);
    ctx.stroke();
    ctx.shadowBlur = 0;
    texture.needsUpdate = true;
  }
  return { texture, draw };
}

export function mountRobot(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  registration = false,
  workshop = false,
) {
  const renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
  const camera = new OrthographicCamera(-3, 3, 2.65, -2.65, 0.1, 40);
  camera.position.z = 12;
  const scene = new Scene();
  const figure = new Group();
  const head = new Group();
  const spin = new Group();
  scene.add(spin);
  spin.add(figure);
  figure.add(head);
  head.position.y = 0.54;
  const display = makeDisplay();
  const shell = new MeshStandardMaterial({ color: 0xf8faff, roughness: 0.31 });
  const joint = new MeshStandardMaterial({ color: 0x182353, roughness: 0.36 });
  const enamel = new MeshStandardMaterial({ color: 0x304fff, roughness: 0.23 });
  const trim = new MeshStandardMaterial({ color: 0xabbff9, metalness: 0.24, roughness: 0.32 });
  const lamp = new MeshStandardMaterial({ color: 0xacffff, emissive: 0x30ccff });
  const screen = new MeshStandardMaterial({
    color: 0x000000,
    emissive: 0xffffff,
    emissiveMap: display.texture,
    roughness: 0.43,
  });
  const ball = new SphereGeometry(1, 32, 20);
  function add(
    parent: Group,
    geometry: SphereGeometry | RoundedBoxGeometry | CylinderGeometry,
    material: MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
  ) {
    const part = new Mesh(geometry, material);
    part.position.set(x, y, z);
    parent.add(part);
    return part;
  }
  function oval(
    parent: Group,
    material: MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const part = add(parent, ball, material, x, y, z);
    part.scale.set(w, h, d);
    return part;
  }
  function box(
    parent: Group,
    material: MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r: number,
  ) {
    return add(parent, new RoundedBoxGeometry(w, h, d, 10, r), material, x, y, z);
  }
  // Rounded helmets use a deep bevel, then compress along the viewing axis.
  box(head, shell, 0, 0, 0, 3.12, 2.22, 1.97, 0.96);
  box(head, trim, 0, -0.025, 0.53, 2.81, 1.88, 1.5, 0.74).scale.z = 0.68;
  const visor = box(head, screen, 0, -0.03, 0.61, 2.73, 1.8, 1.49, 0.74);
  visor.scale.z = 0.65;
  // Project once over the front instead of repeating the display on each bevel.
  const { position, uv } = visor.geometry.attributes;
  for (let n = 0; n < position.count; n++) {
    uv.setXY(n, position.getX(n) / 2.92 + 0.5, position.getY(n) / 1.9 + 0.5);
  }
  add(head, new CylinderGeometry(0.038, 0.058, 0.45, 16), trim, 0, 1.25, 0);
  oval(head, enamel, 0, 1.51, 0, 0.155, 0.155, 0.155);
  oval(head, lamp, 0, 1.55, 0.105, 0.08, 0.08, 0.06);

  oval(figure, joint, 0, -0.58, 0, 0.48, 0.28, 0.44);
  box(figure, shell, 0, -1.21, 0, 1.67, 1.39, 1.34, 0.66);
  oval(figure, enamel, 0, -1.21, 0.64, 0.31, 0.31, 0.06);
  for (const side of [-1, 1]) {
    box(figure, shell, side * 0.064, -1.2, 0.703, 0.057, 0.285, 0.026, 0.012).rotation.z =
      side * 0.47;
    oval(head, joint, side * 1.49, 0, 0, 0.26, 0.57, 0.56);
    oval(head, enamel, side * 1.57, 0, 0, 0.27, 0.51, 0.51);
    oval(head, trim, side * 1.74, 0, 0, 0.13, 0.39, 0.39);
    oval(head, enamel, side * 1.81, 0, 0, 0.09, 0.28, 0.28);
    oval(figure, joint, side * 0.4, -1.8, 0, 0.23, 0.23, 0.23);
    oval(figure, shell, side * 0.43, -1.91, 0.13, 0.33, 0.31, 0.44);
    oval(figure, enamel, side * 0.43, -2.07, 0.21, 0.28, 0.17, 0.37);
  }
  oval(figure, shell, 0, -1.24, 0.703, 0.048, 0.048, 0.025);

  // The board shares the robot's coordinate system so that fingers and sign
  // stay together while it turns. No form values other than the handle enter the texture.
  function makeSign() {
    const board = new Group();
    figure.add(board);
    const surface = document.createElement('canvas');
    surface.width = 800;
    surface.height = 192;
    const ctx = surface.getContext('2d')!;
    const texture = new CanvasTexture(surface);
    texture.colorSpace = SRGBColorSpace;
    const face = new MeshStandardMaterial({
      color: 0x000000,
      emissive: 0xffffff,
      emissiveMap: texture,
      roughness: 0.56,
    });
    box(board, shell, 0, 0, 0, 3.35, 0.99, 0.24, 0.12);
    const panel = box(board, face, 0, 0, 0.114, 3.21, 0.84, 0.09, 0.044);
    const { position, uv } = panel.geometry.attributes;
    for (let i = 0; i < position.count; i++)
      uv.setXY(i, position.getX(i) / 3.21 + 0.5, position.getY(i) / 0.84 + 0.5);
    let previous = '';
    return {
      board,
      update(text: string) {
        if (previous === text) return;
        previous = text;
        const gradient = ctx.createLinearGradient(0, 0, 800, 192);
        gradient.addColorStop(0, '#201876');
        gradient.addColorStop(1, '#3555ef');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 800, 192);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 112px Arial';
        ctx.fillStyle = '#ffffff';
        const label = text.length > 16 ? text.slice(0, 15) + '…' : text;
        ctx.fillText(label, 400, 103, 508);
        ctx.fillStyle = '#ffec84';
        for (const x of [61, 739]) {
          ctx.beginPath();
          for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4,
              r = i % 2 ? 11 : 32;
            ctx.lineTo(x + r * Math.cos(a), 96 + r * Math.sin(a));
          }
          ctx.fill();
        }
        texture.needsUpdate = true;
      },
      dispose() {
        face.dispose();
        texture.dispose();
      },
    };
  }
  const sign = registration ? makeSign() : null;
  const signStart = performance.now();
  let greeting = 'Welcome!',
    mail = false,
    lift = 0;
  const accents: MeshStandardMaterial[] = [];
  let task = 'idle',
    lastAction = performance.now(),
    photoLift = 0,
    typing = 0,
    sip = 0,
    thinking = 0;
  function deskScene() {
    function accent(color: number) {
      const material = new MeshStandardMaterial({ color, roughness: 0.48 });
      accents.push(material);
      return material;
    }
    const peach = accent(0xffab73),
      sage = accent(0x47dcaf),
      paper = accent(0xffdf94),
      wood = accent(0xa66339);
    const desk = new Group();
    scene.add(desk);
    desk.rotation.x = 0.15;
    box(desk, wood, 0, -2.05, 1, 5.46, 0.24, 2.45, 0.11);
    box(desk, paper, 0, -1.97, 1, 5.51, 0.16, 2.5, 0.08);
    for (const s of [-1, 1])
      box(desk, wood, 2.25 * s, -2.42, 1.55, 0.22, 0.8, 0.25, 0.05).rotation.z = 0.15 * s;
    box(desk, trim, 0, -1.79, 1.08, 2.12, 0.14, 1.43, 0.07);
    const lid = box(desk, trim, 0, -1.22, 1.91, 2.16, 1.2, 0.13, 0.06);
    lid.rotation.x = 0.15;
    oval(desk, shell, 0, -1.23, 2, 0.17, 0.17, 0.04);
    for (let i = 0; i < 3; i++) {
      box(
        desk,
        [enamel, shell, peach][i],
        -1.88,
        -1.8 + i * 0.18,
        0.96,
        1.08,
        0.17,
        0.85,
        0.045,
      ).rotation.y = 0.15 * (1 - i);
    }
    add(desk, new CylinderGeometry(0.35, 0.26, 0.48, 24), shell, -1.87, -1.12, 0.96);
    for (let i = -2; i <= 2; i++) {
      const leaf = oval(
        desk,
        i % 2 ? sage : accent(0x169e7f),
        -1.86 + i * 0.155,
        -0.66 - i * i * 0.062,
        0.97,
        0.125,
        0.4,
        0.12,
      );
      leaf.rotation.z = -i * 0.48;
    }
    const mug = new Group();
    figure.add(mug);
    add(mug, new CylinderGeometry(0.34, 0.29, 0.57, 32), peach, 0, 0, 0);
    oval(mug, wood, 0, 0.287, 0, 0.3, 0.036, 0.3);
    oval(mug, peach, 0.34, 0, 0, 0.15, 0.16, 0.068);
    const photo = new Group();
    figure.add(photo);
    box(photo, shell, 0, 0, 0, 1.32, 1.19, 0.065, 0.03);
    box(photo, enamel, 0, 0.08, 0.04, 1.13, 0.87, 0.025, 0.012);
    oval(photo, paper, 0.24, 0.24, 0.075, 0.17, 0.17, 0.015);
    oval(photo, trim, -0.18, -0.21, 0.064, 0.39, 0.14, 0.02);
    oval(photo, sage, 0.2, -0.25, 0.09, 0.35, 0.1, 0.024);
    const question = new Group();
    figure.add(question);
    // Raised question mark sculpted along its arc.
    for (let i = 0; i <= 15; i++) {
      const a = Math.PI - (i * Math.PI) / 10;
      oval(question, paper, 0.25 * Math.cos(a), 0.18 + 0.25 * Math.sin(a), 0, 0.087, 0.087, 0.085);
    }
    box(question, paper, 0, -0.12, 0, 0.17, 0.25, 0.17, 0.08);
    oval(question, paper, 0, -0.46, 0, 0.108, 0.108, 0.108);
    return { mug, photo, question };
  }
  const desk = workshop ? deskScene() : null;
  function arm(side: number) {
    const shoulder = new Vector3(0.67 * side, -1.08, 0);
    const forearm = oval(figure, enamel, 0, 0, 0, 0.19, 0.19, 0.19);
    const palm = new Group();
    figure.add(palm);
    oval(palm, shell, 0, 0, 0, 0.37, 0.36, 0.26);
    for (const i of [-1, 0, 1]) {
      oval(palm, shell, i * 0.213, 0.23, 0, 0.138, i ? 0.265 : 0.325, 0.176).rotation.z = -i * 0.14;
    }
    oval(palm, shell, -side * 0.28, 0.07, 0.07, 0.154, 0.226, 0.174).rotation.z = side * 0.55;
    const up = new Vector3(0, 1, 0);
    const delta = new Vector3();
    const rest = new Vector3();
    const grip = new Vector3();
    const hide = new Vector3(side * 0.55, 0.51, 1.44);
    return (t: number, cover: number, wave: number) => {
      rest.set(
        side * (1.21 + 0.64 * wave),
        -1.31 + 1.27 * wave + 0.05 * Math.sin(t + side),
        0.31 + 0.42 * wave,
      );
      if (desk) {
        rest.set(
          side * (1.02 - typing * 0.36),
          -1.32 + 0.14 * typing * Math.sin(t * 14 + side * 1.6),
          0.75,
        );
        if (side === 1)
          rest.lerp(grip.set(desk.mug.position.x - 0.25, desk.mug.position.y, 0.94), sip);
        else rest.lerp(grip.set(-1.49, -0.62, 1.36), photoLift);
      }
      if (sign) {
        grip.set(side * 1.64, sign.board.position.y - 0.03, 1.39);
        rest.lerp(grip, lift);
      }
      palm.position.lerpVectors(rest, hide, cover);
      palm.position.z += 0.61 * Math.sin(cover * Math.PI);
      palm.rotation.z = MathUtils.lerp(
        MathUtils.lerp(
          side * (2.6 * (1 - wave) + wave * (0.14 + 0.34 * Math.sin(t * 6))),
          side * 1.57,
          lift,
        ),
        side * 0.25,
        cover,
      );
      delta.subVectors(palm.position, shoulder);
      forearm.position.lerpVectors(shoulder, palm.position, 0.5);
      forearm.scale.y = delta.length() * 0.58;
      forearm.quaternion.setFromUnitVectors(up, delta.normalize());
    };
  }
  const left = arm(-1),
    right = arm(1);
  scene.add(new AmbientLight(0xe5ecff, 1.24));
  for (const [color, power, x, y, z] of [
    [0xfffaff, 2.44, -4, 7, 4],
    [0x7798ff, 2.6, 4, 0, -3],
    [0x7484ff, 0.78, 1, -4, 1],
  ]) {
    const light = new DirectionalLight(color, power);
    light.position.set(x, y, z);
    scene.add(light);
  }
  const cool = new Color(0x30ccff),
    hot = new Color(0xff3122);
  let x = 0,
    y = 0,
    cover = 0,
    frame = 0,
    previous = 0;
  let focus = false,
    failures = 0,
    hover = false,
    shake = 0,
    saluteStart: number | null = null;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const draw = (ms: number) => {
    frame = 0;
    // Idle motion only needs 30 fps. Keep a full refresh rate for quick gestures.
    if (ms - previous < 31 && !motion.matches && Math.abs(Number(focus) - cover) < 0.01) {
      invalidate();
      return;
    }
    const still = motion.matches;
    const dt = still ? 1 : Math.min((ms - previous) / 1000, 0.1);
    previous = ms;
    if (still) {
      x = 0;
      y = 0;
      hover = false;
    }
    const t = still ? 0 : ms / 1000;
    const happy = saluteStart !== null && !focus;
    const turn =
      still || focus || saluteStart === null ? 1 : MathUtils.clamp((ms - saluteStart) / 980, 0, 1);
    spin.rotation.y = Math.PI * 2 * turn * turn * (3 - 2 * turn);
    spin.position.y = 0.26 * Math.sin(turn * Math.PI);
    const anger = focus || happy ? 0 : Math.min(failures, 3);
    cover = still ? Number(focus) : MathUtils.damp(cover, Number(focus), 13, dt);
    const wave =
      focus || anger || still ? 0 : Math.max(0, Math.min(1, (Math.sin(t * 0.92) - 0.66) * 4));
    const wobble = still
      ? 0
      : Math.max(0, 1 - (ms - shake) / 570) * Math.sin((ms - shake) * 0.037) * anger;
    figure.position.y = 0.04 + Math.sin(t * 2) * 0.085;
    figure.rotation.y = MathUtils.damp(figure.rotation.y, focus ? 0 : 0.15 + x * 0.32, 8, dt);
    figure.rotation.z = 0.028 * Math.cos(t * 1.5) + wobble * 0.045;
    head.rotation.x = MathUtils.damp(head.rotation.x, focus ? 0.12 : y * 0.2, 9, dt);
    head.rotation.z = MathUtils.damp(
      head.rotation.z,
      hover && !anger && !focus ? -0.18 : 0.044 + 0.04 * Math.sin(t),
      9,
      dt,
    );
    if (sign) {
      const target = Number(!focus && !happy && (still || ms - signStart > 460));
      lift = still ? target : MathUtils.damp(lift, target, 9, dt);
      sign.board.visible = lift > 0.05;
      sign.board.position.set(0, -2.9 + lift * (1.7 + 0.036 * Math.sin(t * 3.4)), 1.22);
      sign.board.scale.setScalar(lift);
      sign.update(mail ? 'Mail time!' : greeting);
      if (!focus && !happy) {
        figure.rotation.y *= 0.69;
        head.rotation.z += still ? 0 : Math.sin(t * 3) * 0.007;
      }
    }
    if (desk) {
      function ease(n: number, on: boolean) {
        return still ? Number(on) : MathUtils.damp(n, Number(on), 9, dt);
      }
      const idle = (ms - lastAction) % 16000;
      const coffee = !still && idle > 8750 && idle < 11500;
      const active = idle < 8300 || still;
      photoLift = ease(photoLift, task === 'photo' && active);
      typing = ease(typing, task === 'write' && active);
      thinking = ease(thinking, task === 'ask' && active);
      sip = ease(sip, coffee);
      figure.rotation.y *= 0.25;
      figure.position.y = 0.06;
      head.rotation.x += 0.19 * typing - 0.08 * sip;
      head.rotation.z -= 0.18 * thinking;
      desk.photo.position.set(-1.61, -1.37 + photoLift * 1.12, 1.1);
      desk.photo.rotation.z = 0.18;
      desk.photo.scale.setScalar(photoLift);
      desk.mug.position.set(1.78 - 1.47 * sip, -1.81 + 1.58 * sip, 1.21);
      desk.mug.rotation.z = 0.45 * sip;
      desk.question.position.set(1.87, 1.64 + 0.055 * Math.sin(t * 4), 0.26);
      desk.question.scale.setScalar(thinking);
      desk.question.rotation.z = -0.21;
    }
    const cheer = happy && !still ? Math.sin(turn * Math.PI) : 0;
    left(t, cover, cheer);
    right(t, cover, Math.max(cheer, wave));
    lamp.emissive.lerpColors(cool, hot, anger / 3);
    const blink = t % 4.9;
    display.draw(
      focus || (blink > 4.68 && blink < 4.82) ? 0 : 1,
      anger,
      Math.round(x * 17),
      hover && !anger,
      happy,
    );
    renderer.render(scene, camera);
    if (!still && !document.hidden) frame = requestAnimationFrame(draw);
  };
  function invalidate() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, 1050 / Math.max(w, h)));
    renderer.setSize(w, h, false);
    const half = workshop ? Math.max(3.04, (3.14 * h) / w) : Math.max(2.58, (2.45 * h) / w);
    camera.top = half;
    camera.bottom = -half;
    camera.right = (half * w) / h;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    invalidate();
  }
  function look(e: PointerEvent) {
    if (motion.matches) return;
    const rect = canvas.getBoundingClientRect();
    x = MathUtils.clamp((e.clientX - rect.left - rect.width / 2) / rect.width, -1, 1);
    y = MathUtils.clamp((e.clientY - rect.top - rect.height / 2) / rect.height, -1, 1);
    hover = Math.hypot(x, y) < 0.31;
  }
  function portrait(event: Event) {
    const image = (event as CustomEvent<HTMLCanvasElement>).detail;
    image.width = canvas.width;
    image.height = canvas.height;
    display.draw(1, 0, 0, true, true);
    renderer.render(scene, camera);
    image.getContext('2d')?.drawImage(canvas, 0, 0);
    image.dataset.ready = 'true';
    invalidate();
  }
  canvas.addEventListener('pilot-portrait', portrait);
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  window.addEventListener('pointermove', look);
  document.addEventListener('visibilitychange', invalidate);
  motion.addEventListener('change', invalidate);
  resize();
  return {
    work(action: string) {
      task = action;
      lastAction = performance.now();
      invalidate();
    },
    salute(active: boolean) {
      saluteStart = active ? performance.now() : null;
      invalidate();
    },
    update(hidden: boolean, count: number, label?: string, emailFocused = false) {
      greeting = label ?? 'Welcome!';
      mail = emailFocused;
      if (hidden || count > failures) saluteStart = null;
      if (count > failures) shake = performance.now();
      focus = hidden;
      failures = count;
      invalidate();
    },
    dispose() {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('pilot-portrait', portrait);
      observer.disconnect();
      window.removeEventListener('pointermove', look);
      document.removeEventListener('visibilitychange', invalidate);
      motion.removeEventListener('change', invalidate);
      scene.traverse((part) => {
        if (part instanceof Mesh && part.geometry !== ball) part.geometry.dispose();
      });
      ball.dispose();
      for (const material of [screen, shell, joint, enamel, trim, lamp]) material.dispose();
      accents.forEach((m) => m.dispose());
      sign?.dispose();
      display.texture.dispose();
      renderer.dispose();
    },
  };
}
