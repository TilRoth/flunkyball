// three.js scene: field, bottle, ball, people, cameras. Knows nothing about rules.
import * as THREE from 'three';
import { BALL_R, BOTTLE_H, BOTTLE_R, HAND, teamFrame, toLocal, toWorld } from './config.js';
import { FIELD_HALF_WIDTH } from './field.js';

export const TEAM_COLORS = [0x2e86de, 0xd63031];
export const TEAM_CSS = ['#2e86de', '#d63031'];

export function createView(canvas, overlay) {
  const ctx = overlay.getContext('2d');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8cbbe0);
  scene.fog = new THREE.Fog(0x8cbbe0, 30, 70);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a6b2a, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(5, 12, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 14, bottom: -14, near: 1, far: 40 });
  scene.add(sun);

  const grass = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshLambertMaterial({ color: 0x4f8f3a }));
  grass.rotation.x = -Math.PI / 2;
  grass.receiveShadow = true;
  scene.add(grass);
  const lines = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(2 * FIELD_HALF_WIDTH - 2, 0.01, 0.06), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    scene.add(m);
    return m;
  });
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.09, 0.12, 24), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  mark.rotation.x = -Math.PI / 2;
  mark.position.y = 0.006;
  scene.add(mark);

  const profile = [[0, 0], [1, 0], [1, 0.62], [0.95, 0.7], [0.42, 0.86], [0.36, 0.97], [0.38, 1], [0, 1]]
    .map(([r, y]) => new THREE.Vector2(r * BOTTLE_R, (y - 0.5) * BOTTLE_H));
  const bottle = new THREE.Mesh(new THREE.LatheGeometry(profile, 24), new THREE.MeshStandardMaterial({ color: 0x2f7d32, roughness: 0.2, metalness: 0.1 }));
  bottle.castShadow = true;
  const label = new THREE.Mesh(new THREE.CylinderGeometry(BOTTLE_R * 1.01, BOTTLE_R * 1.01, BOTTLE_H * 0.25, 24, 1, true), new THREE.MeshLambertMaterial({ color: 0xf5e6b8 }));
  label.position.y = -BOTTLE_H * 0.1;
  bottle.add(label);
  scene.add(bottle);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 16), new THREE.MeshStandardMaterial({ color: 0xe3f03a, roughness: 0.7 }));
  ball.castShadow = true;
  scene.add(ball);

  // Seen from the race camera, people and the ball are small: rings on the grass mark them.
  const ring = (inner, outer, color) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }));
    m.rotation.x = -Math.PI / 2;
    return m;
  };
  const ballRing = ring(0.25, 0.38, 0xffd400);
  ballRing.visible = false;
  scene.add(ballRing);

  let people = [[], []];
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const handPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  let distance = 7;

  function figure(color) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.9, 4, 12), new THREE.MeshLambertMaterial({ color }));
    body.position.y = 0.67;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), new THREE.MeshLambertMaterial({ color: 0xf1c27d }));
    head.position.y = 1.45;
    head.castShadow = true;
    const r = ring(0.38, 0.55, color);
    r.position.y = 0.01;
    g.add(body, head, r);
    scene.add(g);
    return g;
  }

  const v3 = (p) => new THREE.Vector3(p.x, p.y, p.z);

  const view = {
    renderer, scene, camera, ctx, ball, bottle, ballRing,
    get people() { return people; },

    setField(d, bottleScale = 1) {
      distance = d;
      lines[0].position.set(0, 0.005, d);
      lines[1].position.set(0, 0.005, -d);
      bottle.scale.setScalar(bottleScale);
    },

    // Players stand in pairs either side of the throwing spot (x = 0) behind their line; teamSizes [n0, n1], 0 for nobody.
    setPeople(teamSizes) {
      for (const g of people.flat()) scene.remove(g);
      people = teamSizes.map((n, t) => Array.from({ length: n }, () => figure(TEAM_COLORS[t])));
      view.lineUp();
    },
    lineUp() {
      people.forEach((team, t) => {
        const f = teamFrame(t, distance);
        team.forEach((g, i) => {
          const p = toWorld(f, { x: (i % 2 ? 1 : -1) * (0.65 + 1.3 * Math.floor(i / 2)), y: 0, z: 0.5 });
          g.position.set(p.x, 0, p.z);
          g.rotation.y = t === 0 ? 0 : Math.PI;
          g.visible = true;
        });
      });
    },

    // Behind team's line looking at the bottle, as the thrower sees it.
    throwCam(team) {
      const f = teamFrame(team, distance);
      camera.position.copy(v3(toWorld(f, { x: 0, y: 1.75, z: 1.3 })));
      camera.lookAt(v3(toWorld(f, { x: 0, y: 0.35, z: -distance })));
      handPlane.set(new THREE.Vector3(0, 0, 1), -toWorld(f, HAND).z);
    },
    // From behind team's players, higher up, watching the other side throw toward us.
    watchCam(team) {
      const f = teamFrame(team, distance);
      camera.position.copy(v3(toWorld(f, { x: 0, y: 3.2, z: 3.5 })));
      camera.lookAt(v3(toWorld(f, { x: 0, y: 0, z: -distance * 0.75 })));
    },
    // High over team's end: the whole field fits, that team at the bottom of the screen.
    raceCam(team) {
      const aspect = camera.aspect, { sign } = teamFrame(team, distance);
      const h = Math.max(distance * 2 + 3, (distance * 2 + 3) * 0.75 / aspect) * 0.95;
      camera.position.set(0, h, sign * (distance * 0.55 + 1.6)); // shifted toward team: the DRINK button sits at the bottom
      camera.lookAt(0, 0, sign * 2);
    },

    // Finger on screen → hand position in the thrower's frame, kept within arm's reach.
    handAt(team, x, y) {
      ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(handPlane, hit)) return { ...HAND };
      const l = toLocal(teamFrame(team, distance), hit);
      return { x: Math.max(-0.8, Math.min(0.8, l.x)), y: Math.max(0.3, Math.min(2.1, l.y)), z: HAND.z };
    },
    toScreen(p) {
      const v = v3(p).project(camera);
      return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    },
    ballScreenRadius() {
      const c = view.toScreen(ball.position), e = view.toScreen(ball.position.clone().addScaledVector(camera.up, BALL_R));
      return Math.hypot(e.x - c.x, e.y - c.y);
    },

    syncBody(mesh, body) {
      const p = body.translation(), q = body.rotation();
      mesh.position.set(p.x, p.y, p.z);
      mesh.quaternion.set(q.x, q.y, q.z, q.w);
    },

    resize() {
      const w = innerWidth, h = innerHeight;
      // Size the canvases in pixels to the visible viewport. CSS 100vh is taller than it on phones
      // with the address bar showing, which stretched the picture and drew the ball below the finger.
      renderer.setSize(w, h);
      overlay.style.width = `${w}px`;
      overlay.style.height = `${h}px`;
      overlay.width = w * devicePixelRatio;
      overlay.height = h * devicePixelRatio;
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    render() {
      ballRing.position.set(ball.position.x, 0.012, ball.position.z);
      renderer.render(scene, camera);
    },
  };
  return view;
}
