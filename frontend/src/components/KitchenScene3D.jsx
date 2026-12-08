import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RotateCcw, Eye, Wind, Thermometer, Activity } from 'lucide-react';

const SENSOR_PROBE_DETAILS = {
  dht11: {
    id: 'dht11',
    title: 'DHT11 Thermal & Humidity Probe',
    subtitle: 'GPIO 4 • Digital Single-Wire',
    metricsKey: ['temperature_c', 'humidity_percent'],
    summary:
      'Mounted under the canopy lip away from direct flame contact to measure rising cooking heat (°C) and steam/humidity (%).',
  },
  mq135: {
    id: 'mq135',
    title: 'MQ-135 Gas-Sensitive Probe',
    subtitle: 'GPIO 34 • Analog Raw (0–1023)',
    metricsKey: ['mq135_analog_raw_0_1023'],
    summary:
      'Monitors broad cooking vapours, thermal fumes, and volatile exhaust gases as an uncalibrated raw analog response (not calibrated CO₂ ppm).',
  },
  gp2y1010au0f: {
    id: 'gp2y1010au0f',
    title: 'GP2Y1010AU0F Optical Dust Probe',
    subtitle: 'GPIO 35 / GPIO 25 • Analog + Dust Index',
    metricsKey: ['gp2y1010_analog_raw_0_1023', 'gp2y1010_relative_dust_index'],
    summary:
      'Optical scattering chamber measuring airborne cooking smoke & aerosol density via raw voltage response and relative dust-response index.',
  },
  exhaust_fan: {
    id: 'exhaust_fan',
    title: '12V DC Exhaust Fan Assembly',
    subtitle: 'Reference Demand = 30 + Activity × 70%',
    metricsKey: ['fan_demand_percent'],
    summary:
      '7-blade axial extractor inside the hood plenum. Visual RPM scales directly with the AI ventilation reference command (30%–100%).',
  },
  burner: {
    id: 'burner',
    title: 'Active Gas Burner & Cookware',
    subtitle: 'Virtual Thermal & Smoke Source',
    metricsKey: ['cooking_intensity', 'smoke_intensity'],
    summary:
      'Drives heat, moisture, volatile vapour, and smoke plume generation inside the virtual kitchen environment.',
  },
};

function createRadialParticleTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    2,
    size / 2,
    size / 2,
    size / 2
  );
  grad.addColorStop(0, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.35, 'rgba(235,244,239,0.55)');
  grad.addColorStop(0.7, 'rgba(200,218,210,0.18)');
  grad.addColorStop(1, 'rgba(200,218,210,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createTextLabelSprite(text, accentColor = '#84A98C') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(14, 59, 46, 0.88)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(8, 10, 240, 44, 14);
  } else {
    ctx.rect(8, 10, 240, 44);
  }
  ctx.fill();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#FAF9F5';
  ctx.font = '600 22px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 33);

  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.62, 0.155, 1);
  return sprite;
}

export default function KitchenScene3D({
  twinState,
  compact = false,
  onSelectProbe,
  className = '',
}) {
  const containerRef = useRef(null);
  const stateRef = useRef(twinState);
  stateRef.current = twinState;

  const controlsRef = useRef(null);
  const cameraRef = useRef(null);
  const fanGroupRef = useRef(null);
  const hoodCutawayMeshRef = useRef(null);
  const streamlinesGroupRef = useRef(null);

  const [cutawayOpen, setCutawayOpen] = useState(true);
  const [showFlowLines, setShowFlowLines] = useState(true);
  const [hoveredInfo, setHoveredInfo] = useState(null);
  const [selectedProbe, setSelectedProbe] = useState(null);

  const cutawayRef = useRef(cutawayOpen);
  cutawayRef.current = cutawayOpen;
  const flowRef = useRef(showFlowLines);
  flowRef.current = showFlowLines;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || (compact ? 430 : 560);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#131917');
    scene.fog = new THREE.FogExp2('#131917', 0.042);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 40);
    if (compact) {
      camera.position.set(3.15, 2.35, 3.65);
    } else {
      camera.position.set(3.4, 2.5, 4.15);
    }
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 1.55, 0);
    controls.minDistance = 2.1;
    controls.maxDistance = 7.5;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.minPolarAngle = Math.PI * 0.16;
    controlsRef.current = controls;

    // Lighting setup: architectural warm studio + cool sage rim + under-hood LED
    const hemiLight = new THREE.HemisphereLight('#E7F0EA', '#1C2220', 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF6EA', 1.85);
    keyLight.position.set(4.5, 6.2, 4.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 16;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#93C5AA', 0.65);
    fillLight.position.set(-4.2, 3.2, 2.5);
    scene.add(fillLight);

    const hoodStripLight = new THREE.PointLight('#FFF8EC', 1.4, 4.5, 1.6);
    hoodStripLight.position.set(0, 2.38, 0.05);
    scene.add(hoodStripLight);

    const burnerGlowLight = new THREE.PointLight('#3B82F6', 0, 2.5, 2.0);
    burnerGlowLight.position.set(0.42, 1.05, 0.25);
    scene.add(burnerGlowLight);

    // Materials
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#232927',
      roughness: 0.88,
      metalness: 0.08,
    });
    const counterMat = new THREE.MeshStandardMaterial({
      color: '#525759',
      roughness: 0.42,
      metalness: 0.14,
    });
    const cabinetMat = new THREE.MeshStandardMaterial({
      color: '#1A201E',
      roughness: 0.72,
      metalness: 0.12,
    });
    const stainlessMat = new THREE.MeshStandardMaterial({
      color: '#C9D0D3',
      roughness: 0.24,
      metalness: 0.86,
    });
    const brushedDarkSteelMat = new THREE.MeshStandardMaterial({
      color: '#323A3D',
      roughness: 0.36,
      metalness: 0.78,
    });
    const hobGlassMat = new THREE.MeshStandardMaterial({
      color: '#0D1011',
      roughness: 0.12,
      metalness: 0.45,
    });
    const castIronMat = new THREE.MeshStandardMaterial({
      color: '#1D1E20',
      roughness: 0.78,
      metalness: 0.35,
    });

    // Kitchen Architectural Backdrop & Floor Grid
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshStandardMaterial({ color: '#141918', roughness: 0.92 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const gridHelper = new THREE.GridHelper(10, 20, '#2C4A3E', '#1E2A25');
    gridHelper.position.y = 0.004;
    scene.add(gridHelper);

    // Backsplash wall
    const backsplash = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 3.8, 0.16),
      wallMat
    );
    backsplash.position.set(0, 1.9, -0.78);
    backsplash.receiveShadow = true;
    scene.add(backsplash);

    // Countertop & lower cabinet
    const cabinet = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 0.86, 1.32),
      cabinetMat
    );
    cabinet.position.set(0, 0.43, -0.04);
    cabinet.castShadow = true;
    cabinet.receiveShadow = true;
    scene.add(cabinet);

    const countertop = new THREE.Mesh(
      new THREE.BoxGeometry(4.68, 0.08, 1.4),
      counterMat
    );
    countertop.position.set(0, 0.9, -0.02);
    countertop.castShadow = true;
    countertop.receiveShadow = true;
    scene.add(countertop);

    // Rotary stove knobs on front edge
    for (let i = 0; i < 4; i += 1) {
      const knob = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.038, 0.04, 24),
        stainlessMat
      );
      knob.rotation.x = Math.PI / 2;
      knob.position.set(-0.45 + i * 0.3, 0.76, 0.64);
      scene.add(knob);
    }

    // 4-Burner Gas Hob
    const hobFrame = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.035, 1.04),
      hobGlassMat
    );
    hobFrame.position.set(0, 0.955, 0.02);
    hobFrame.receiveShadow = true;
    scene.add(hobFrame);

    const burnerCoords = [
      [-0.42, -0.22],
      [0.42, -0.22],
      [-0.42, 0.24],
      [0.42, 0.24], // index 3: Active primary burner
    ];

    const interactables = [];

    burnerCoords.forEach(([bx, bz], idx) => {
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.12, 0.024, 28),
        castIronMat
      );
      cap.position.set(bx, 0.985, bz);
      if (idx === 3) {
        cap.userData = { probeId: 'burner' };
        interactables.push(cap);
      }
      scene.add(cap);

      // Cross grate bars
      const grateBar1 = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.018, 0.025),
        castIronMat
      );
      grateBar1.position.set(bx, 1.01, bz);
      scene.add(grateBar1);

      const grateBar2 = new THREE.Mesh(
        new THREE.BoxGeometry(0.025, 0.018, 0.38),
        castIronMat
      );
      grateBar2.position.set(bx, 1.01, bz);
      scene.add(grateBar2);
    });

    // Flame assembly on active front-right burner [0.42, 0.24]
    const activePos = new THREE.Vector3(0.42, 1.0, 0.24);
    const flameGroup = new THREE.Group();
    flameGroup.position.copy(activePos);
    scene.add(flameGroup);

    const flameOuterMat = new THREE.MeshBasicMaterial({
      color: '#38BDF8',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const flameInnerMat = new THREE.MeshBasicMaterial({
      color: '#F59E0B',
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const outerFlameRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.11, 0.09, 28, 1, true),
      flameOuterMat
    );
    outerFlameRing.position.y = 0.03;
    flameGroup.add(outerFlameRing);

    const innerFlameRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.075, 0.065, 24, 1, true),
      flameInnerMat
    );
    innerFlameRing.position.y = 0.025;
    flameGroup.add(innerFlameRing);

    // Individual flame jets around ring
    const jetFlames = [];
    for (let i = 0; i < 14; i += 1) {
      const angle = (i / 14) * Math.PI * 2;
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.02, 0.075, 8),
        flameOuterMat
      );
      cone.position.set(Math.cos(angle) * 0.115, 0.032, Math.sin(angle) * 0.115);
      flameGroup.add(cone);
      jetFlames.push(cone);
    }

    // Stainless Frying Pan / Sauté Vessel over active burner
    const panGroup = new THREE.Group();
    panGroup.position.set(0.42, 1.03, 0.24);
    scene.add(panGroup);

    const panBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.19, 0.085, 36, 1, true),
      stainlessMat
    );
    panBody.material.side = THREE.DoubleSide;
    panBody.position.y = 0.042;
    panBody.castShadow = true;
    panBody.userData = { probeId: 'burner' };
    panGroup.add(panBody);
    interactables.push(panBody);

    const panBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.188, 0.188, 0.015, 32),
      brushedDarkSteelMat
    );
    panBase.position.y = 0.008;
    panGroup.add(panBase);

    const panContentsMat = new THREE.MeshStandardMaterial({
      color: '#5C3A21',
      roughness: 0.4,
      metalness: 0.08,
      emissive: '#3D1505',
      emissiveIntensity: 0.15,
    });
    const panContents = new THREE.Mesh(
      new THREE.CylinderGeometry(0.195, 0.185, 0.018, 28),
      panContentsMat
    );
    panContents.position.y = 0.026;
    panGroup.add(panContents);

    const panHandle = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 0.022, 0.34),
      brushedDarkSteelMat
    );
    panHandle.position.set(0, 0.07, 0.36);
    panHandle.rotation.x = -0.14;
    panGroup.add(panHandle);

    // Exhaust Range Hood Canopy + Chimney Duct
    const hoodGroup = new THREE.Group();
    scene.add(hoodGroup);

    const chimneyDuct = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 1.25, 0.48),
      stainlessMat
    );
    chimneyDuct.position.set(0, 3.25, -0.44);
    chimneyDuct.castShadow = true;
    hoodGroup.add(chimneyDuct);

    // Hood main canopy housing (with front translucent cutaway option)
    const hoodCanopyTop = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 0.16, 1.05),
      stainlessMat
    );
    hoodCanopyTop.position.set(0, 2.58, -0.14);
    hoodCanopyTop.castShadow = true;
    hoodGroup.add(hoodCanopyTop);

    const hoodSideLeft = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.18, 1.05),
      stainlessMat
    );
    hoodSideLeft.position.set(-1.035, 2.41, -0.14);
    hoodGroup.add(hoodSideLeft);

    const hoodSideRight = hoodSideLeft.clone();
    hoodSideRight.position.x = 1.035;
    hoodGroup.add(hoodSideRight);

    const hoodBackSkirt = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.18, 0.08),
      stainlessMat
    );
    hoodBackSkirt.position.set(0, 2.41, -0.62);
    hoodGroup.add(hoodBackSkirt);

    // Front visor (semi-transparent when cutaway active so user sees internal spinning blades!)
    const frontVisorMat = new THREE.MeshStandardMaterial({
      color: '#C9D0D3',
      roughness: 0.25,
      metalness: 0.82,
      transparent: true,
      opacity: 0.28,
    });
    const hoodFrontVisor = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 0.18, 0.06),
      frontVisorMat
    );
    hoodFrontVisor.position.set(0, 2.41, 0.36);
    hoodGroup.add(hoodFrontVisor);
    hoodCutawayMeshRef.current = hoodFrontVisor;

    // Under-hood LED light strip
    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(1.78, 0.016, 0.06),
      new THREE.MeshBasicMaterial({ color: '#FFF4DE' })
    );
    ledStrip.position.set(0, 2.49, 0.25);
    hoodGroup.add(ledStrip);

    // Exhaust Intake Plenum & Spinning 7-Blade Fan Wheel inside Hood
    const fanRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.022, 14, 48),
      brushedDarkSteelMat
    );
    fanRing.rotation.x = Math.PI / 2;
    fanRing.position.set(0, 2.46, -0.14);
    hoodGroup.add(fanRing);

    const fanRotorGroup = new THREE.Group();
    fanRotorGroup.position.set(0, 2.46, -0.14);
    hoodGroup.add(fanRotorGroup);
    fanGroupRef.current = fanRotorGroup;

    const fanHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.06, 24),
      new THREE.MeshStandardMaterial({
        color: '#0E3B2E',
        roughness: 0.35,
        metalness: 0.55,
      })
    );
    fanHub.userData = { probeId: 'exhaust_fan' };
    fanRotorGroup.add(fanHub);
    interactables.push(fanHub);

    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#84A98C',
      roughness: 0.28,
      metalness: 0.65,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 7; i += 1) {
      const bladePivot = new THREE.Group();
      bladePivot.rotation.y = (i / 7) * Math.PI * 2;
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.012, 0.075),
        bladeMat
      );
      blade.position.set(0.18, 0, 0);
      blade.rotation.x = 0.42;
      blade.userData = { probeId: 'exhaust_fan' };
      bladePivot.add(blade);
      fanRotorGroup.add(bladePivot);
      interactables.push(blade);
    }

    // 3 Mounted Sensor Probes Under Hood Canopy Lip (Strictly Fixed Scope)
    // 1. DHT11
    const dhtGroup = new THREE.Group();
    dhtGroup.position.set(-0.62, 2.31, 0.34);
    const dhtMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.11, 0.045),
      new THREE.MeshStandardMaterial({ color: '#0284C7', roughness: 0.4 })
    );
    dhtMesh.userData = { probeId: 'dht11' };
    dhtGroup.add(dhtMesh);
    interactables.push(dhtMesh);
    const dhtLabel = createTextLabelSprite('DHT11', '#38BDF8');
    dhtLabel.position.set(0, -0.14, 0.05);
    dhtGroup.add(dhtLabel);
    hoodGroup.add(dhtGroup);

    // 2. MQ-135
    const mqGroup = new THREE.Group();
    mqGroup.position.set(0.0, 2.31, 0.34);
    const mqBoard = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.1, 0.03),
      new THREE.MeshStandardMaterial({ color: '#1D4ED8', roughness: 0.45 })
    );
    mqBoard.userData = { probeId: 'mq135' };
    mqGroup.add(mqBoard);
    interactables.push(mqBoard);
    const mqCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 0.055, 20),
      stainlessMat
    );
    mqCap.rotation.x = Math.PI / 2;
    mqCap.position.set(0, 0, -0.04);
    mqCap.userData = { probeId: 'mq135' };
    mqGroup.add(mqCap);
    interactables.push(mqCap);
    const mqLabel = createTextLabelSprite('MQ-135', '#FBBF24');
    mqLabel.position.set(0, -0.14, 0.05);
    mqGroup.add(mqLabel);
    hoodGroup.add(mqGroup);

    // 3. GP2Y1010AU0F
    const dustGroup = new THREE.Group();
    dustGroup.position.set(0.62, 2.31, 0.34);
    const dustMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.095, 0.065),
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.55 })
    );
    dustMesh.userData = { probeId: 'gp2y1010au0f' };
    dustGroup.add(dustMesh);
    interactables.push(dustMesh);
    const dustHole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.072, 16),
      castIronMat
    );
    dustHole.rotation.x = Math.PI / 2;
    dustHole.userData = { probeId: 'gp2y1010au0f' };
    dustGroup.add(dustHole);
    interactables.push(dustHole);
    const dustLabel = createTextLabelSprite('GP2Y1010', '#A3E635');
    dustLabel.position.set(0, -0.14, 0.05);
    dustGroup.add(dustLabel);
    hoodGroup.add(dustGroup);

    // Vapour / Smoke Plume Particle System (420 particles pulled toward hood intake)
    const PARTICLE_COUNT = 420;
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    const particleMeta = new Array(PARTICLE_COUNT).fill(null).map(() => ({
      age: Math.random(),
      life: 1.0 + Math.random() * 1.4,
      offsetX: (Math.random() - 0.5) * 0.24,
      offsetZ: (Math.random() - 0.5) * 0.24,
      swirlSpeed: (Math.random() - 0.5) * 2.1,
      swirlRadius: 0.06 + Math.random() * 0.16,
    }));

    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      positions[i * 3] = 0.42 + particleMeta[i].offsetX;
      positions[i * 3 + 1] = 1.12 + particleMeta[i].age * 1.3;
      positions[i * 3 + 2] = 0.24 + particleMeta[i].offsetZ;
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const particleMat = new THREE.PointsMaterial({
      size: 0.24,
      map: createRadialParticleTexture(),
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      color: '#D8E6DF',
      blending: THREE.NormalBlending,
    });

    const smokePoints = new THREE.Points(particleGeo, particleMat);
    scene.add(smokePoints);

    // Aerodynamic Suction Streamlines (subtle glowing upward curves)
    const streamlinesGroup = new THREE.Group();
    const streamlineCurves = [];
    const streamlinePaths = [
      [
        new THREE.Vector3(0.42, 1.25, 0.24),
        new THREE.Vector3(0.28, 1.72, 0.12),
        new THREE.Vector3(0.08, 2.25, -0.08),
        new THREE.Vector3(0.0, 2.52, -0.14),
      ],
      [
        new THREE.Vector3(0.56, 1.28, 0.36),
        new THREE.Vector3(0.36, 1.82, 0.18),
        new THREE.Vector3(0.14, 2.28, -0.05),
        new THREE.Vector3(0.06, 2.5, -0.14),
      ],
      [
        new THREE.Vector3(0.22, 1.28, 0.14),
        new THREE.Vector3(0.12, 1.8, 0.04),
        new THREE.Vector3(-0.04, 2.28, -0.1),
        new THREE.Vector3(-0.05, 2.5, -0.14),
      ],
    ];

    streamlinePaths.forEach((pts) => {
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.006, 6, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: '#84A98C',
        transparent: true,
        opacity: 0.35,
      });
      const mesh = new THREE.Mesh(tubeGeo, tubeMat);
      streamlinesGroup.add(mesh);

      // Travelling air bead along each streamline
      const bead = new THREE.Mesh(
        new THREE.SphereGeometry(0.018, 10, 10),
        new THREE.MeshBasicMaterial({ color: '#A7F3D0', transparent: true, opacity: 0.8 })
      );
      streamlinesGroup.add(bead);
      streamlineCurves.push({ curve, tubeMat, bead, phase: Math.random() });
    });
    scene.add(streamlinesGroup);
    streamlinesGroupRef.current = streamlinesGroup;

    // Raycaster hover + click interaction
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const handlePointerMove = (e) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0 && hits[0].object.userData?.probeId) {
        const info = SENSOR_PROBE_DETAILS[hits[0].object.userData.probeId];
        setHoveredInfo({
          ...info,
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        });
        renderer.domElement.style.cursor = 'pointer';
      } else {
        setHoveredInfo(null);
        renderer.domElement.style.cursor = 'grab';
      }
    };

    const handleClick = (e) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0 && hits[0].object.userData?.probeId) {
        const probe = SENSOR_PROBE_DETAILS[hits[0].object.userData.probeId];
        setSelectedProbe(probe);
        if (onSelectProbe) onSelectProbe(probe);
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('click', handleClick);

    // Responsive ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        const h = entry.contentRect.height;
        if (w > 0 && h > 0) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
      }
    });
    resizeObserver.observe(container);

    // 60fps animation loop driven purely via stateRef
    let animFrameId = 0;
    let lastTime = performance.now();

    const animate = (now) => {
      animFrameId = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const snap = stateRef.current;
      const controlsState = snap?.controls || {};
      const ventState = snap?.ventilation || {};
      const sensorsState = snap?.sensors || {};

      const stoveOn = Boolean(controlsState.stove_on);
      const cookingPct = Number(controlsState.cooking_intensity || 0);
      const smokePct = Number(controlsState.smoke_intensity || 0);
      const fanDemandPct = Number(ventState.fan_demand_percent || 37.0);
      const dustIndex = Number(sensorsState.gp2y1010_relative_dust_index || 10.5);

      // Cutaway visor visibility
      if (hoodCutawayMeshRef.current) {
        hoodCutawayMeshRef.current.material.opacity = cutawayRef.current ? 0.24 : 0.96;
      }
      if (streamlinesGroupRef.current) {
        streamlinesGroupRef.current.visible = flowRef.current;
      }

      // Spin 7-blade exhaust fan proportionally to fanDemandPct (30%-100%)
      if (fanGroupRef.current) {
        const motionFactor = prefersReducedMotion ? 0.25 : 1.0;
        const omega = (1.6 + (fanDemandPct / 100) * 18.0) * motionFactor;
        fanGroupRef.current.rotation.y += omega * dt;
      }

      // Flame intensity & flicker
      const flameStrength = stoveOn ? Math.max(0.18, cookingPct / 100) : 0;
      const flicker = prefersReducedMotion
        ? 1
        : 0.94 + Math.sin(now * 0.019) * 0.06 + Math.cos(now * 0.031) * 0.04;
      flameGroup.visible = stoveOn && flameStrength > 0.02;
      if (flameGroup.visible) {
        const s = (0.45 + flameStrength * 0.72) * flicker;
        flameGroup.scale.set(0.8 + flameStrength * 0.22, s, 0.8 + flameStrength * 0.22);
        flameOuterMat.opacity = 0.45 + flameStrength * 0.45;
        flameInnerMat.opacity = 0.28 + flameStrength * 0.45;
        burnerGlowLight.intensity = (0.4 + flameStrength * 1.8) * flicker;
      } else {
        burnerGlowLight.intensity = 0;
      }

      // Pan contents sizzle tint
      panContentsMat.emissiveIntensity = stoveOn ? 0.12 + (cookingPct / 100) * 0.5 : 0.03;

      // Smoke & vapour plume physics
      const emissionIntensity = Math.min(
        1.0,
        (smokePct / 100) * 0.65 + (dustIndex / 100) * 0.45 + (stoveOn ? 0.12 : 0.03)
      );
      particleMat.opacity = 0.08 + emissionIntensity * 0.56;
      particleMat.size = 0.18 + emissionIntensity * 0.18;
      // Slightly warmer/denser grey when high smoke, light steam when gentle simmer
      const greyTone = 0.88 - emissionIntensity * 0.34;
      particleMat.color.setRGB(greyTone, greyTone + 0.03, greyTone + 0.02);

      const suctionPull = 0.35 + (fanDemandPct / 100) * 1.45;
      const riseRate = (0.42 + (cookingPct / 100) * 0.65 + (fanDemandPct / 100) * 0.75) *
        (prefersReducedMotion ? 0.3 : 1.0);

      const posAttr = particleGeo.getAttribute('position');
      for (let i = 0; i < PARTICLE_COUNT; i += 1) {
        const meta = particleMeta[i];
        meta.age += (dt * riseRate) / meta.life;
        if (meta.age >= 1) {
          meta.age = 0;
          meta.offsetX = (Math.random() - 0.5) * 0.22;
          meta.offsetZ = (Math.random() - 0.5) * 0.22;
        }
        const t = meta.age;
        // Start at pan (0.42, 1.12, 0.24) and funnel smoothly into hood plenum (0.0, 2.48, -0.14)
        const targetX = 0.0;
        const targetZ = -0.14;
        const pull = Math.pow(t, 1.25) * Math.min(1, suctionPull * 0.85);
        const swirl =
          Math.sin(t * 7.5 + now * 0.002 * meta.swirlSpeed) *
          meta.swirlRadius *
          (1 - pull * 0.65);

        const x = 0.42 * (1 - pull) + targetX * pull + meta.offsetX * (1 - pull * 0.45) + swirl;
        const y = 1.12 + t * 1.38;
        const z = 0.24 * (1 - pull) + targetZ * pull + meta.offsetZ * (1 - pull * 0.45);

        posAttr.setXYZ(i, x, y, z);
      }
      posAttr.needsUpdate = true;

      // Suction streamline beads
      streamlineCurves.forEach((item) => {
        item.tubeMat.opacity = 0.14 + (fanDemandPct / 100) * 0.48;
        item.phase = (item.phase + dt * (0.45 + (fanDemandPct / 100) * 1.4)) % 1;
        const pt = item.curve.getPointAt(item.phase);
        item.bead.position.copy(pt);
        item.bead.material.opacity = 0.3 + (fanDemandPct / 100) * 0.65;
      });

      controls.update();
      renderer.render(scene, camera);
    };

    animFrameId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animFrameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('click', handleClick);
      controls.dispose();
      renderer.dispose();
    };
  }, [compact]);

  const handleResetCamera = () => {
    if (!cameraRef.current || !controlsRef.current) return;
    if (compact) {
      cameraRef.current.position.set(3.15, 2.35, 3.65);
    } else {
      cameraRef.current.position.set(3.4, 2.5, 4.15);
    }
    controlsRef.current.target.set(0, 1.55, 0);
    controlsRef.current.update();
  };

  const sensors = twinState?.sensors || {};
  const prediction = twinState?.prediction || {};
  const ventilation = twinState?.ventilation || {};

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-[#2C4A3E]/60 bg-[#131917] shadow-card ${className}`}
    >
      {/* WebGL Canvas Container */}
      <div
        ref={containerRef}
        className={`w-full ${compact ? 'h-[400px] md:h-[445px]' : 'h-[480px] md:h-[580px]'}`}
        aria-label="Interactive 3D EcoHoods Virtual Kitchen and Ventilation Hood Digital Twin"
      />

      {/* Top Overlay Badges */}
      <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#84A98C]/40 bg-[#0E3B2E]/85 px-3 py-1 text-[11px] font-semibold tracking-wider text-[#FAF9F5] backdrop-blur-md">
          <span
            className={`h-2 w-2 rounded-full ${
              twinState?.is_simulated ? 'bg-amber-400' : 'bg-emerald-400'
            }`}
          />
          {twinState?.data_label || 'SIMULATED SENSOR DATA'}
        </span>
        {twinState?.auto_phase && twinState?.mode === 'auto' && (
          <span className="rounded-full border border-white/15 bg-black/55 px-3 py-1 text-[11px] font-medium text-[#D8E2D7] backdrop-blur-md">
            {twinState.auto_phase}
          </span>
        )}
      </div>

      {/* Top-Right Controls */}
      <div className="absolute right-4 top-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCutawayOpen((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition-colors ${
            cutawayOpen
              ? 'border-[#84A98C]/60 bg-[#0E3B2E]/85 text-[#FAF9F5]'
              : 'border-white/20 bg-black/55 text-[#D8E2D7] hover:bg-black/75'
          }`}
          title="Toggle hood cutaway inspection window"
        >
          <Eye className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Cutaway</span>
        </button>

        <button
          type="button"
          onClick={() => setShowFlowLines((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition-colors ${
            showFlowLines
              ? 'border-[#84A98C]/60 bg-[#0E3B2E]/85 text-[#FAF9F5]'
              : 'border-white/20 bg-black/55 text-[#D8E2D7] hover:bg-black/75'
          }`}
          title="Toggle suction airflow streamlines"
        >
          <Wind className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Suction Flow</span>
        </button>

        <button
          type="button"
          onClick={handleResetCamera}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-black/55 px-2.5 py-1.5 text-xs font-medium text-[#D8E2D7] backdrop-blur-md transition-colors hover:bg-black/75"
          title="Reset 3D camera framing"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Reset View</span>
        </button>
      </div>

      {/* Bottom Live Readout Bar */}
      <div className="pointer-events-none absolute inset-x-4 bottom-4 flex flex-wrap items-end justify-between gap-3">
        <div className="rounded-xl border border-white/15 bg-black/65 px-3.5 py-2 text-xs text-[#FAF9F5] backdrop-blur-md">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <Thermometer className="h-3.5 w-3.5 text-sky-400" />
              <span className="font-mono font-semibold">
                {sensors.temperature_c != null ? `${sensors.temperature_c.toFixed(1)} °C` : '--'}
              </span>
            </span>
            <span className="font-mono text-[#D8E2D7]">
              RH {sensors.humidity_percent != null ? `${sensors.humidity_percent.toFixed(1)}%` : '--'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-[#84A98C]" />
              <span className="font-semibold text-[#A7F3D0]">
                {prediction.predicted_activity || 'Idle'}
              </span>
            </span>
            <span className="font-mono font-semibold text-amber-300">
              Fan Cmd: {ventilation.fan_demand_percent != null ? `${ventilation.fan_demand_percent.toFixed(1)}%` : '37.0%'}
            </span>
          </div>
        </div>

        <div className="hidden rounded-lg border border-white/10 bg-black/55 px-2.5 py-1 text-[11px] text-[#D8E2D7] backdrop-blur-md md:block">
          Drag to orbit • Scroll to zoom • Click sensors or fan to inspect
        </div>
      </div>

      {/* Hover Tooltip */}
      {hoveredInfo && (
        <div
          className="pointer-events-none absolute z-20 max-w-[230px] rounded-lg border border-[#84A98C]/50 bg-[#0E3B2E]/95 px-3 py-2 text-xs text-[#FAF9F5] shadow-lg backdrop-blur-md"
          style={{
            left: Math.min(hoveredInfo.x + 14, 420),
            top: Math.max(hoveredInfo.y - 16, 48),
          }}
        >
          <p className="font-semibold text-[#A7F3D0]">{hoveredInfo.title}</p>
          <p className="mt-0.5 text-[11px] text-[#D8E2D7]">{hoveredInfo.subtitle}</p>
        </div>
      )}

      {/* Selected Probe Mini-Popover */}
      {selectedProbe && !compact && (
        <div className="absolute bottom-16 right-4 z-20 max-w-xs rounded-xl border border-[#84A98C]/50 bg-[#0E3B2E]/95 p-3.5 text-xs text-[#FAF9F5] shadow-xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-semibold text-[#A7F3D0]">{selectedProbe.title}</p>
              <p className="font-mono text-[11px] text-[#D8E2D7]">{selectedProbe.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedProbe(null)}
              className="rounded px-1.5 py-0.5 text-xs text-[#D8E2D7] hover:bg-white/10"
            >
              ×
            </button>
          </div>
          <p className="mt-2 leading-relaxed text-[#E5EDE9]">{selectedProbe.summary}</p>
        </div>
      )}
    </div>
  );
}
