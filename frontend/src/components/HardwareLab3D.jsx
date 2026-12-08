import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RotateCcw, Focus, Cable } from 'lucide-react';
import {
  WIRE_CATEGORIES,
  HARDWARE_COMPONENTS,
  HARDWARE_WIRES,
} from '../data/hardwareData';

const COMPONENT_POSITIONS = {
  laptop_link: [-2.75, 0.2, -0.55],
  esp32: [-1.45, 0.16, -0.35],
  breadboard: [0.0, 0.12, 0.1],
  dht11: [-1.35, 0.14, 1.05],
  mq135: [-0.35, 0.16, 1.15],
  gp2y1010au0f: [0.72, 0.16, 1.15],
  resistors: [0.18, 0.18, -0.1],
  capacitors: [0.68, 0.19, -0.1],
  lm2596: [1.45, 0.16, -0.95],
  supply12v: [2.65, 0.25, -0.95],
  l298n: [1.75, 0.22, 0.25],
  fan12v: [2.78, 0.35, 0.85],
  lm393_note: [-2.45, 0.12, 1.05],
};

function createBenchLabel(text, bg = 'rgba(14, 59, 46, 0.88)', border = '#84A98C') {
  const canvas = document.createElement('canvas');
  canvas.width = 280;
  canvas.height = 60;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(6, 8, 268, 44, 12);
  } else {
    ctx.rect(6, 8, 268, 44);
  }
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#FAF9F5';
  ctx.font = '600 21px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 140, 31);

  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })
  );
  sprite.scale.set(0.68, 0.145, 1);
  return sprite;
}

export default function HardwareLab3D({
  selectedComponentId,
  selectedWireId,
  onSelectComponent,
  onSelectWire,
  className = '',
}) {
  const containerRef = useRef(null);
  const cameraRef = useRef(null);
  const controlsRef = useRef(null);

  const [wireFilter, setWireFilter] = useState('all');
  const [isolateSelection, setIsolateSelection] = useState(false);
  const [hoveredItem, setHoveredItem] = useState(null);

  const selectedCompRef = useRef(selectedComponentId);
  selectedCompRef.current = selectedComponentId;
  const selectedWireRef = useRef(selectedWireId);
  selectedWireRef.current = selectedWireId;
  const wireFilterRef = useRef(wireFilter);
  wireFilterRef.current = wireFilter;
  const isolateRef = useRef(isolateSelection);
  isolateRef.current = isolateSelection;

  const targetFocusRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 520;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EAE8E0');

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 35);
    camera.position.set(0.2, 3.85, 4.35);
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
    renderer.toneMappingExposure = 1.08;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0.2, 0.1, 0.15);
    controls.minDistance = 1.8;
    controls.maxDistance = 8.2;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minPolarAngle = Math.PI * 0.12;
    controlsRef.current = controls;

    // Bright lab lighting
    const hemi = new THREE.HemisphereLight('#FFFFFF', '#B7C0B9', 1.1);
    scene.add(hemi);

    const mainLight = new THREE.DirectionalLight('#FFFDF8', 1.65);
    mainLight.position.set(3.5, 6.8, 4.2);
    mainLight.castShadow = true;
    mainLight.shadow.mapSize.width = 1024;
    mainLight.shadow.mapSize.height = 1024;
    scene.add(mainLight);

    const rimLight = new THREE.DirectionalLight('#CBD8CE', 0.55);
    rimLight.position.set(-4.5, 4.0, -3.5);
    scene.add(rimLight);

    // ESD Engineering Workbench Mat
    const tableBase = new THREE.Mesh(
      new THREE.BoxGeometry(8.5, 0.14, 5.2),
      new THREE.MeshStandardMaterial({ color: '#D6D4CB', roughness: 0.78 })
    );
    tableBase.position.set(0.1, -0.09, 0.1);
    tableBase.receiveShadow = true;
    scene.add(tableBase);

    const esdMat = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 0.03, 3.6),
      new THREE.MeshStandardMaterial({ color: '#1F2A26', roughness: 0.85 })
    );
    esdMat.position.set(0.1, 0.0, 0.1);
    esdMat.receiveShadow = true;
    scene.add(esdMat);

    const esdGrid = new THREE.GridHelper(6.6, 22, '#355447', '#273831');
    esdGrid.position.set(0.1, 0.018, 0.1);
    scene.add(esdGrid);

    const interactables = [];
    const componentMeshes = {};
    const wireMeshes = [];

    const registerComponentMesh = (compId, group, labelText, labelOffset = [0, 0.42, 0]) => {
      group.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          child.userData = { type: 'component', id: compId };
          interactables.push(child);
        }
      });
      const compMeta = HARDWARE_COMPONENTS.find((c) => c.id === compId);
      const isExcluded = compId === 'lm393_note';
      const label = createBenchLabel(
        labelText || compMeta?.shortLabel || compId,
        isExcluded ? 'rgba(120, 53, 15, 0.9)' : 'rgba(14, 59, 46, 0.88)',
        isExcluded ? '#F59E0B' : '#84A98C'
      );
      label.position.set(labelOffset[0], labelOffset[1], labelOffset[2]);
      group.add(label);
      scene.add(group);
      componentMeshes[compId] = group;
    };

    // Highlight halo ring moved onto selected component
    const selectionHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.48, 36),
      new THREE.MeshBasicMaterial({
        color: '#0E3B2E',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    selectionHalo.rotation.x = -Math.PI / 2;
    selectionHalo.visible = false;
    scene.add(selectionHalo);

    // 1. Laptop Serial Terminal Marker
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.laptop_link);
      const usbPort = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.18, 0.56),
        new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.5 })
      );
      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.36, 0.52),
        new THREE.MeshStandardMaterial({ color: '#0F172A', emissive: '#0E3B2E', emissiveIntensity: 0.45 })
      );
      screen.position.set(-0.2, 0.24, 0);
      screen.rotation.z = 0.2;
      g.add(usbPort, screen);
      const lbl = createBenchLabel('Laptop USB (115200)', 'rgba(30, 58, 138, 0.9)', '#60A5FA');
      lbl.position.set(0, 0.54, 0);
      g.add(lbl);
      scene.add(g);
    }

    // 2. ESP32 DevKit V1
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.esp32);
      const pcb = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.04, 0.96),
        new THREE.MeshStandardMaterial({ color: '#14181A', roughness: 0.45 })
      );
      const rfShield = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.06, 0.38),
        new THREE.MeshStandardMaterial({ color: '#D1D5DB', roughness: 0.25, metalness: 0.85 })
      );
      rfShield.position.set(0, 0.05, -0.18);
      const usbPlug = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.045, 0.1),
        new THREE.MeshStandardMaterial({ color: '#CBD5E1', metalness: 0.8, roughness: 0.25 })
      );
      usbPlug.position.set(0, 0.04, 0.46);
      const pinRowL = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.05, 0.84),
        new THREE.MeshStandardMaterial({ color: '#D4AF37', metalness: 0.75, roughness: 0.3 })
      );
      pinRowL.position.set(-0.2, 0.04, 0);
      const pinRowR = pinRowL.clone();
      pinRowR.position.x = 0.2;
      g.add(pcb, rfShield, usbPlug, pinRowL, pinRowR);
      registerComponentMesh('esp32', g, 'ESP32 DevKit', [0, 0.42, 0]);
    }

    // 3. 830-Point Breadboard
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.breadboard);
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, 0.08, 0.72),
        new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.55 })
      );
      const powerRed = new THREE.Mesh(
        new THREE.BoxGeometry(1.48, 0.01, 0.025),
        new THREE.MeshBasicMaterial({ color: '#DC2626' })
      );
      powerRed.position.set(0, 0.042, -0.3);
      const powerBlue = new THREE.Mesh(
        new THREE.BoxGeometry(1.48, 0.01, 0.025),
        new THREE.MeshBasicMaterial({ color: '#2563EB' })
      );
      powerBlue.position.set(0, 0.042, 0.3);
      const centerTrough = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.012, 0.06),
        new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.7 })
      );
      centerTrough.position.y = 0.04;
      g.add(body, powerRed, powerBlue, centerTrough);
      registerComponentMesh('breadboard', g, 'Breadboard (Conceptual)', [0, 0.42, 0]);
    }

    // 4. DHT11
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.dht11);
      const pcb = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.03, 0.38),
        new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.5 })
      );
      const housing = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.14, 0.24),
        new THREE.MeshStandardMaterial({ color: '#0EA5E9', roughness: 0.35 })
      );
      housing.position.set(0, 0.08, 0.02);
      g.add(pcb, housing);
      registerComponentMesh('dht11', g, 'DHT11 (GPIO 4)', [0, 0.4, 0]);
    }

    // 5. MQ-135
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.mq135);
      const pcb = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.03, 0.46),
        new THREE.MeshStandardMaterial({ color: '#1D4ED8', roughness: 0.45 })
      );
      const meshDome = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 0.16, 24),
        new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.3, metalness: 0.85 })
      );
      meshDome.position.set(0, 0.095, -0.04);
      g.add(pcb, meshDome);
      registerComponentMesh('mq135', g, 'MQ-135 (GPIO 34)', [0, 0.42, 0]);
    }

    // 6. GP2Y1010AU0F
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.gp2y1010au0f);
      const caseBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.54, 0.18, 0.4),
        new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.5 })
      );
      const aperture = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, 0.2, 20),
        new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.8 })
      );
      aperture.position.set(0, 0.01, 0);
      g.add(caseBox, aperture);
      registerComponentMesh('gp2y1010au0f', g, 'GP2Y1010AU0F', [0, 0.42, 0]);
    }

    // 7. Resistors
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.resistors);
      for (let i = 0; i < 3; i += 1) {
        const resBody = new THREE.Mesh(
          new THREE.CylinderGeometry(0.025, 0.025, 0.14, 12),
          new THREE.MeshStandardMaterial({ color: '#D6B88D', roughness: 0.5 })
        );
        resBody.rotation.z = Math.PI / 2;
        resBody.position.set(0, 0.04, (i - 1) * 0.09);
        g.add(resBody);
      }
      registerComponentMesh('resistors', g, 'Resistors', [0, 0.34, 0]);
    }

    // 8. Capacitors
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.capacitors);
      const elecCap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.16, 20),
        new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.35 })
      );
      elecCap.position.set(0, 0.08, 0);
      const cerCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.04, 14, 14),
        new THREE.MeshStandardMaterial({ color: '#D97706', roughness: 0.4 })
      );
      cerCap.scale.set(1, 1.1, 0.5);
      cerCap.position.set(0.11, 0.05, 0.06);
      g.add(elecCap, cerCap);
      registerComponentMesh('capacitors', g, 'Capacitors', [0, 0.36, 0]);
    }

    // 9. LM2596 Buck Converter
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.lm2596);
      const pcb = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 0.03, 0.34),
        new THREE.MeshStandardMaterial({ color: '#1E40AF', roughness: 0.45 })
      );
      const inductor = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.12, 0.14),
        new THREE.MeshStandardMaterial({ color: '#1F2937', roughness: 0.6 })
      );
      inductor.position.set(0.05, 0.075, 0);
      const cap1 = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 0.13, 16),
        new THREE.MeshStandardMaterial({ color: '#CBD5E1', metalness: 0.8, roughness: 0.25 })
      );
      cap1.position.set(-0.15, 0.08, 0.04);
      const trimPot = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.09, 0.06),
        new THREE.MeshStandardMaterial({ color: '#2563EB', roughness: 0.4 })
      );
      trimPot.position.set(0.17, 0.06, -0.08);
      g.add(pcb, inductor, cap1, trimPot);
      registerComponentMesh('lm2596', g, 'LM2596 Buck (5V)', [0, 0.4, 0]);
    }

    // 10. 12V DC Power Supply
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.supply12v);
      const chassis = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.28, 0.56),
        new THREE.MeshStandardMaterial({ color: '#3F3F46', roughness: 0.45, metalness: 0.65 })
      );
      const led = new THREE.Mesh(
        new THREE.SphereGeometry(0.025, 10, 10),
        new THREE.MeshBasicMaterial({ color: '#22C55E' })
      );
      led.position.set(-0.28, 0.145, 0.2);
      const postPos = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.08, 12),
        new THREE.MeshStandardMaterial({ color: '#DC2626', roughness: 0.4 })
      );
      postPos.position.set(0.18, 0.17, 0.2);
      const postNeg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.08, 12),
        new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.4 })
      );
      postNeg.position.set(0.28, 0.17, 0.2);
      g.add(chassis, led, postPos, postNeg);
      registerComponentMesh('supply12v', g, '12V DC Supply', [0, 0.46, 0]);
    }

    // 11. L298N Motor Driver
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.l298n);
      const pcb = new THREE.Mesh(
        new THREE.BoxGeometry(0.58, 0.035, 0.58),
        new THREE.MeshStandardMaterial({ color: '#DC2626', roughness: 0.42 })
      );
      const heatsink = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.28, 0.12),
        new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.5, metalness: 0.55 })
      );
      heatsink.position.set(0, 0.16, -0.14);
      const termL = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.1, 0.18),
        new THREE.MeshStandardMaterial({ color: '#2563EB', roughness: 0.4 })
      );
      termL.position.set(-0.2, 0.07, 0.14);
      const termR = termL.clone();
      termR.position.x = 0.2;
      g.add(pcb, heatsink, termL, termR);
      registerComponentMesh('l298n', g, 'L298N (Verify Fan)', [0, 0.5, 0]);
    }

    // 12. 12V DC Exhaust Fan
    let benchFanRotor = null;
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.fan12v);
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(0.68, 0.68, 0.18),
        new THREE.MeshStandardMaterial({ color: '#18181B', roughness: 0.6 })
      );
      const shroud = new THREE.Mesh(
        new THREE.TorusGeometry(0.27, 0.035, 14, 36),
        new THREE.MeshStandardMaterial({ color: '#27272A', roughness: 0.5 })
      );
      shroud.position.z = 0.095;
      benchFanRotor = new THREE.Group();
      benchFanRotor.position.z = 0.06;
      const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.08, 20),
        new THREE.MeshStandardMaterial({ color: '#0E3B2E', roughness: 0.4 })
      );
      hub.rotation.x = Math.PI / 2;
      benchFanRotor.add(hub);
      for (let i = 0; i < 7; i += 1) {
        const pivot = new THREE.Group();
        pivot.rotation.z = (i / 7) * Math.PI * 2;
        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(0.17, 0.065, 0.015),
          new THREE.MeshStandardMaterial({ color: '#84A98C', roughness: 0.4 })
        );
        blade.position.x = 0.16;
        blade.rotation.x = 0.45;
        pivot.add(blade);
        benchFanRotor.add(pivot);
      }
      g.rotation.y = -0.35;
      g.add(frame, shroud, benchFanRotor);
      registerComponentMesh('fan12v', g, '12V Fan (Actuation Off)', [0, 0.58, 0]);
    }

    // 13. LM393 Optional Unconfirmed Note Pad
    {
      const g = new THREE.Group();
      g.position.set(...COMPONENT_POSITIONS.lm393_note);
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.025, 0.36),
        new THREE.MeshStandardMaterial({
          color: '#78350F',
          roughness: 0.7,
          transparent: true,
          opacity: 0.65,
        })
      );
      const mod = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.04, 0.16),
        new THREE.MeshStandardMaterial({ color: '#1E3A8A', roughness: 0.5 })
      );
      mod.position.y = 0.035;
      g.add(pad, mod);
      registerComponentMesh('lm393_note', g, 'LM393 (Unconfirmed)', [0, 0.38, 0]);
    }

    // Build 3D Arched Jumper Wires matching HARDWARE_WIRES
    HARDWARE_WIRES.forEach((wire, idx) => {
      const startArr = COMPONENT_POSITIONS[wire.from];
      const endArr = COMPONENT_POSITIONS[wire.to];
      if (!startArr || !endArr) return;

      const jitter = ((idx % 5) - 2) * 0.04;
      const p0 = new THREE.Vector3(startArr[0] + jitter, startArr[1] + 0.06, startArr[2]);
      const p3 = new THREE.Vector3(endArr[0] + jitter, endArr[1] + 0.06, endArr[2]);
      const mid = new THREE.Vector3().addVectors(p0, p3).multiplyScalar(0.5);
      const dist = p0.distanceTo(p3);
      const archHeight = Math.min(0.85, 0.24 + dist * 0.16);
      mid.y += archHeight;
      mid.z += ((idx % 2 === 0 ? 1 : -1) * 0.14);

      const curve = new THREE.QuadraticBezierCurve3(p0, mid, p3);
      const tubeGeo = new THREE.TubeGeometry(curve, 28, 0.015, 8, false);
      const catColor = WIRE_CATEGORIES[wire.category]?.color || '#64748B';
      const tubeMat = new THREE.MeshStandardMaterial({
        color: catColor,
        roughness: 0.38,
        metalness: 0.15,
        transparent: true,
        opacity: 0.92,
        emissive: catColor,
        emissiveIntensity: 0.06,
      });
      const wireMesh = new THREE.Mesh(tubeGeo, tubeMat);
      wireMesh.castShadow = true;
      wireMesh.userData = { type: 'wire', id: wire.id, wire };
      scene.add(wireMesh);
      interactables.push(wireMesh);
      wireMeshes.push({ mesh: wireMesh, wire });
    });

    // Pointer Hover & Click Raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const handlePointerMove = (e) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0) {
        const data = hits[0].object.userData;
        if (data?.type === 'component') {
          const comp = HARDWARE_COMPONENTS.find((c) => c.id === data.id);
          setHoveredItem({
            title: comp?.name || data.id,
            subtitle: 'Click to inspect datasheet & pins',
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
          });
          renderer.domElement.style.cursor = 'pointer';
          return;
        }
        if (data?.type === 'wire') {
          setHoveredItem({
            title: `${data.wire.fromPin} → ${data.wire.toPin}`,
            subtitle: `${data.wire.voltage} • ${WIRE_CATEGORIES[data.wire.category]?.label || ''}`,
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
          });
          renderer.domElement.style.cursor = 'pointer';
          return;
        }
      }
      setHoveredItem(null);
      renderer.domElement.style.cursor = 'grab';
    };

    const handleClick = (e) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0) {
        const data = hits[0].object.userData;
        if (data?.type === 'component' && onSelectComponent) {
          onSelectComponent(data.id);
        } else if (data?.type === 'wire' && onSelectWire) {
          onSelectWire(data.id);
        }
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('click', handleClick);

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

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);

      const selComp = selectedCompRef.current;
      const selWire = selectedWireRef.current;
      const activeFilter = wireFilterRef.current;
      const isolate = isolateRef.current;

      // Move selection halo ring to selected component
      if (selComp && COMPONENT_POSITIONS[selComp]) {
        const [px, , pz] = COMPONENT_POSITIONS[selComp];
        selectionHalo.visible = true;
        selectionHalo.position.set(px, 0.03, pz);
      } else {
        selectionHalo.visible = false;
      }

      // Style wires based on filter, selection & isolation
      wireMeshes.forEach(({ mesh, wire }) => {
        const matchesFilter = activeFilter === 'all' || wire.category === activeFilter;
        const isWireSelected = selWire === wire.id;
        const isLinkedToComp =
          selComp && (wire.from === selComp || wire.to === selComp);

        let opacity = 0.9;
        let emissiveInt = 0.08;
        if (!matchesFilter) {
          opacity = 0.08;
          emissiveInt = 0.0;
        } else if (isolate && (selComp || selWire)) {
          if (isWireSelected || isLinkedToComp) {
            opacity = 1.0;
            emissiveInt = 0.45;
          } else {
            opacity = 0.1;
            emissiveInt = 0.0;
          }
        } else if (isWireSelected || isLinkedToComp) {
          opacity = 1.0;
          emissiveInt = 0.42;
        }

        mesh.material.opacity = opacity;
        mesh.material.emissiveIntensity = emissiveInt;
      });

      // Smooth focus lerp if requested
      if (targetFocusRef.current) {
        controls.target.lerp(targetFocusRef.current, 0.08);
        if (controls.target.distanceTo(targetFocusRef.current) < 0.02) {
          targetFocusRef.current = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };

    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('click', handleClick);
      controls.dispose();
      renderer.dispose();
    };
  }, [onSelectComponent, onSelectWire]);

  const handleResetBench = () => {
    if (!cameraRef.current || !controlsRef.current) return;
    targetFocusRef.current = null;
    cameraRef.current.position.set(0.2, 3.85, 4.35);
    controlsRef.current.target.set(0.2, 0.1, 0.15);
    controlsRef.current.update();
  };

  const handleFocusSelected = () => {
    const id = selectedComponentId;
    if (!id || !COMPONENT_POSITIONS[id] || !cameraRef.current) return;
    const [x, y, z] = COMPONENT_POSITIONS[id];
    targetFocusRef.current = new THREE.Vector3(x, y, z);
    cameraRef.current.position.set(x + 0.55, y + 1.45, z + 1.65);
  };

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-[#CBD3CA] bg-[#EAE8E0] shadow-card ${className}`}>
      <div
        ref={containerRef}
        className="h-[440px] w-full md:h-[540px]"
        aria-label="Interactive 3D EcoHoods Hardware Bench and Wiring Architecture"
      />

      {/* Top Wire Filter Pills */}
      <div className="absolute left-3 top-3 flex max-w-[78%] flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setWireFilter('all')}
          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            wireFilter === 'all'
              ? 'bg-[#0E3B2E] text-[#FAF9F5]'
              : 'border border-[#CBD3CA] bg-[#FAF9F5]/90 text-[#19231F] hover:bg-white'
          }`}
        >
          All Wires ({HARDWARE_WIRES.length})
        </button>
        {Object.entries(WIRE_CATEGORIES).map(([key, meta]) => (
          <button
            key={key}
            type="button"
            onClick={() => setWireFilter(key)}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
              wireFilter === key
                ? 'bg-[#0E3B2E] text-[#FAF9F5]'
                : 'border border-[#CBD3CA] bg-[#FAF9F5]/90 text-[#19231F] hover:bg-white'
            }`}
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: meta.color }}
            />
            {key === 'pwm'
              ? 'PWM (Off)'
              : key.charAt(0).toUpperCase() + key.slice(1)}
          </button>
        ))}
      </div>

      {/* Top-Right Bench Controls */}
      <div className="absolute right-3 top-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setIsolateSelection((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
            isolateSelection
              ? 'border-[#0E3B2E] bg-[#0E3B2E] text-[#FAF9F5]'
              : 'border-[#CBD3CA] bg-[#FAF9F5]/90 text-[#19231F] hover:bg-white'
          }`}
          title="Dim unrelated wires when inspecting a component or wire"
        >
          <Cable className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Isolate</span>
        </button>

        {selectedComponentId && (
          <button
            type="button"
            onClick={handleFocusSelected}
            className="inline-flex items-center gap-1 rounded-lg border border-[#CBD3CA] bg-[#FAF9F5]/90 px-2.5 py-1 text-xs font-medium text-[#19231F] hover:bg-white"
            title="Focus camera on selected component"
          >
            <Focus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Focus</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleResetBench}
          className="inline-flex items-center gap-1 rounded-lg border border-[#CBD3CA] bg-[#FAF9F5]/90 px-2.5 py-1 text-xs font-medium text-[#19231F] hover:bg-white"
          title="Reset workbench camera"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Reset</span>
        </button>
      </div>

      {/* Bottom Conceptual Verification Pill */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-lg border border-[#CBD3CA] bg-[#FAF9F5]/92 px-3 py-1.5 text-[11px] font-medium text-[#3F4A45] backdrop-blur-sm">
          Conceptual bench assembly — click any module or arched jumper wire to inspect pins & verification state.
        </span>
      </div>

      {/* Hover Tooltip */}
      {hoveredItem && (
        <div
          className="pointer-events-none absolute z-20 max-w-xs rounded-lg border border-[#84A98C] bg-[#0E3B2E]/95 px-3 py-2 text-xs text-[#FAF9F5] shadow-lg"
          style={{
            left: Math.min(hoveredItem.x + 12, 420),
            top: Math.max(hoveredItem.y - 14, 48),
          }}
        >
          <p className="font-semibold text-[#A7F3D0]">{hoveredItem.title}</p>
          <p className="mt-0.5 text-[11px] text-[#D8E2D7]">{hoveredItem.subtitle}</p>
        </div>
      )}
    </div>
  );
}
