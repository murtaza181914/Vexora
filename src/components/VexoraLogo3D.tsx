import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { AIState, RgbEffectLevel } from '../types/vexora';
import { VexoraMark } from './VexoraMark';

interface VexoraLogo3DProps {
  aiState: AIState;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  rgbEffects?: RgbEffectLevel;
  interactive?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<VexoraLogo3DProps['size']>, string> = {
  sm: 'w-20 h-20',
  md: 'w-40 h-40',
  lg: 'w-56 h-56 sm:w-64 sm:h-64',
  xl: 'w-64 h-64 sm:w-76 sm:h-76',
};

// Reusable scratch objects to prevent GC inside render loop
const _tmpColorA = new THREE.Color();
const _tmpColorB = new THREE.Color();
const _dummy = new THREE.Object3D();

function createParticleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(125,211,252,0.85)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const VexoraLogo3D: React.FC<VexoraLogo3DProps> = ({
  aiState,
  size = 'lg',
  rgbEffects = 'full',
  interactive = true,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const aiStateRef = useRef<AIState>(aiState);
  const rgbRef = useRef<RgbEffectLevel>(rgbEffects);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    aiStateRef.current = aiState;
  }, [aiState]);

  useEffect(() => {
    rgbRef.current = rgbEffects;
  }, [rgbEffects]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);

    const width = container.clientWidth || 260;
    const height = container.clientHeight || 260;
    renderer.setSize(width, height);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = interactive ? 'none' : 'auto';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 50);
    camera.position.set(0, 0.15, 5.4);

    // Studio environment reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // Lighting rig: hemisphere + key + rim + dynamic core lights
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e1b4b, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 2.0);
    keyLight.position.set(4, 5, 5);
    scene.add(keyLight);

    const cyanLight = new THREE.PointLight(0x22d3ee, 4.0, 12, 1.5);
    cyanLight.position.set(-2.2, 1.4, 2.2);
    scene.add(cyanLight);

    const violetLight = new THREE.PointLight(0x8b5cf6, 4.0, 12, 1.5);
    violetLight.position.set(2.2, -1.2, 2.0);
    scene.add(violetLight);

    // Master hero group
    const heroGroup = new THREE.Group();
    scene.add(heroGroup);

    const disposables: Array<{ dispose: () => void }> = [envTex];

    // 1. Primary Silhouette: Sculpted Outer Beveled V-Chevron Wings
    const leftWingShape = new THREE.Shape();
    leftWingShape.moveTo(-1.42, 1.25);
    leftWingShape.lineTo(-0.84, 1.25);
    leftWingShape.lineTo(0.0, -0.58);
    leftWingShape.lineTo(0.0, -1.38);
    leftWingShape.closePath();

    const rightWingShape = new THREE.Shape();
    rightWingShape.moveTo(1.42, 1.25);
    rightWingShape.lineTo(0.84, 1.25);
    rightWingShape.lineTo(0.0, -0.58);
    rightWingShape.lineTo(0.0, -1.38);
    rightWingShape.closePath();

    const extrudeSettings: THREE.ExtrudeGeometryOptions = {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.055,
      bevelSegments: 3,
    };

    const leftGeo = new THREE.ExtrudeGeometry(leftWingShape, extrudeSettings);
    leftGeo.translate(0, 0, -0.17);
    const rightGeo = new THREE.ExtrudeGeometry(rightWingShape, extrudeSettings);
    rightGeo.translate(0, 0, -0.17);
    disposables.push(leftGeo, rightGeo);

    const armorMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.88,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
      emissive: new THREE.Color(0x082f49),
      emissiveIntensity: 0.45,
    });
    disposables.push(armorMat);

    const leftWing = new THREE.Mesh(leftGeo, armorMat);
    const rightWing = new THREE.Mesh(rightGeo, armorMat);
    heroGroup.add(leftWing, rightWing);

    // 2. Secondary Read: Inner Translucent Holographic V-Prism
    const innerShape = new THREE.Shape();
    innerShape.moveTo(-0.74, 1.05);
    innerShape.lineTo(-0.44, 1.05);
    innerShape.lineTo(0.0, 0.08);
    innerShape.lineTo(0.44, 1.05);
    innerShape.lineTo(0.74, 1.05);
    innerShape.lineTo(0.0, -0.46);
    innerShape.closePath();

    const innerGeo = new THREE.ExtrudeGeometry(innerShape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    innerGeo.translate(0, 0, -0.09);
    disposables.push(innerGeo);

    const prismMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      metalness: 0.25,
      roughness: 0.1,
      transparent: true,
      opacity: 0.82,
      emissive: new THREE.Color(0x06b6d4),
      emissiveIntensity: 0.85,
      clearcoat: 1.0,
    });
    disposables.push(prismMat);

    const innerPrism = new THREE.Mesh(innerGeo, prismMat);
    heroGroup.add(innerPrism);

    // 3. Energy Conduit Tubes tracing the outer V-arms
    const leftCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.38, 1.24, 0.22),
      new THREE.Vector3(-0.72, -0.1, 0.25),
      new THREE.Vector3(0.0, -1.36, 0.22),
      new THREE.Vector3(0.72, -0.1, 0.25),
      new THREE.Vector3(1.38, 1.24, 0.22),
    ]);
    const conduitGeo = new THREE.TubeGeometry(leftCurve, 44, 0.032, 8, false);
    const conduitMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: new THREE.Color(0x22d3ee),
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.4,
    });
    disposables.push(conduitGeo, conduitMat);
    const conduitMesh = new THREE.Mesh(conduitGeo, conduitMat);
    heroGroup.add(conduitMesh);

    const backConduitMesh = conduitMesh.clone();
    backConduitMesh.position.z = -0.44;
    heroGroup.add(backConduitMesh);

    // 4. Floating Central Plasma Core Crystal
    const coreGeo = new THREE.OctahedronGeometry(0.32, 0);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0xa78bfa,
      emissive: new THREE.Color(0x8b5cf6),
      emissiveIntensity: 1.4,
      metalness: 0.15,
      roughness: 0.08,
      clearcoat: 1.0,
    });
    disposables.push(coreGeo, coreMat);
    const coreCrystal = new THREE.Mesh(coreGeo, coreMat);
    coreCrystal.position.set(0, 0.72, 0);
    heroGroup.add(coreCrystal);

    // 5. Twin Orbital Containment Rings + Instanced Orbital Nodes
    const ringGeo1 = new THREE.TorusGeometry(1.75, 0.022, 12, 72);
    const ringMat1 = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x06b6d4),
      emissiveIntensity: 1.2,
      roughness: 0.25,
      metalness: 0.7,
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = Math.PI * 0.36;
    ring1.rotation.y = Math.PI * 0.12;
    heroGroup.add(ring1);

    const ringGeo2 = new THREE.TorusGeometry(2.02, 0.016, 10, 72);
    const ringMat2 = new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: new THREE.Color(0x8b5cf6),
      emissiveIntensity: 1.1,
      roughness: 0.25,
      metalness: 0.7,
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.x = -Math.PI * 0.32;
    ring2.rotation.y = -Math.PI * 0.18;
    heroGroup.add(ring2);
    disposables.push(ringGeo1, ringMat1, ringGeo2, ringMat2);

    // Soundwave rings for speaking/listening states
    const waveGroup = new THREE.Group();
    const waveRings: THREE.Mesh[] = [];
    const waveGeo = new THREE.RingGeometry(1.42, 1.46, 48);
    const waveMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    disposables.push(waveGeo, waveMat);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(waveGeo, waveMat.clone());
      disposables.push(m.material);
      waveGroup.add(m);
      waveRings.push(m);
    }
    heroGroup.add(waveGroup);

    // 6. Instanced Orbiting Micro-Nodes
    const nodeCount = 24;
    const nodeGeo = new THREE.OctahedronGeometry(0.045, 0);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.8,
    });
    const nodeInstanced = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
    nodeInstanced.frustumCulled = false;
    disposables.push(nodeGeo, nodeMat);
    heroGroup.add(nodeInstanced);

    // 7. Surrounding Floating Particle Cloud
    const particleCount = 160;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    const baseRadii = new Float32Array(particleCount);
    const baseAngles = new Float32Array(particleCount);
    const baseY = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i++) {
      const radius = 1.35 + Math.random() * 1.45;
      const angle = Math.random() * Math.PI * 2;
      const y = (Math.random() - 0.5) * 2.6;
      baseRadii[i] = radius;
      baseAngles[i] = angle;
      baseY[i] = y;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;

      const c = i % 2 === 0 ? _tmpColorA.set(0x22d3ee) : _tmpColorA.set(0xa78bfa);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const particleTex = createParticleTexture();
    const particleMat = new THREE.PointsMaterial({
      size: 0.11,
      map: particleTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);
    disposables.push(particleGeo, particleTex, particleMat);

    // Interactive pointer rotation state
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let targetRotX = 0;
    let targetRotY = 0;
    let currentRotX = 0;
    let currentRotY = 0;
    let autoSpinY = 0;

    const canvasEl = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      if (!interactive) return;
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvasEl.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!interactive) return;
      if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        targetRotY += dx * 0.01;
        targetRotX = THREE.MathUtils.clamp(targetRotX + dy * 0.008, -0.7, 0.7);
      } else {
        const rect = canvasEl.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
        targetRotY = nx * 0.25;
        targetRotX = ny * 0.18;
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      isDragging = false;
      try {
        canvasEl.releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    };

    if (interactive) {
      canvasEl.addEventListener('pointerdown', onPointerDown);
      canvasEl.addEventListener('pointermove', onPointerMove);
      canvasEl.addEventListener('pointerup', onPointerUp);
      canvasEl.addEventListener('pointercancel', onPointerUp);
    }

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;

    const onContextLost = (e: Event) => {
      e.preventDefault();
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      setWebglFailed(true);
    };
    canvasEl.addEventListener('webglcontextlost', onContextLost);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, entry.contentRect.width);
        const h = Math.max(1, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      try {
        renderer.compile(scene, camera);
      } catch {
        disposed = true;
        setWebglFailed(true);
      }
    }

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += prefersReducedMotion ? 0 : dt;

      const state = aiStateRef.current;
      const rgbMode = rgbRef.current;
      const rgbScale = rgbMode === 'off' ? 0.35 : rgbMode === 'subtle' ? 0.7 : 1.15;

      // State-dependent kinematics & energy intensity
      let spinSpeed = 0.38;
      let particleSpeed = 0.25;
      let corePulse = 1.1;
      let waveOpacity = 0;

      if (state === 'listening') {
        spinSpeed = 0.55;
        particleSpeed = 0.45;
        corePulse = 1.6 + Math.sin(elapsed * 5.5) * 0.65;
        waveOpacity = 0.45;
      } else if (state === 'thinking') {
        spinSpeed = 1.65;
        particleSpeed = 1.4;
        corePulse = 1.8 + Math.sin(elapsed * 8) * 0.5;
        waveOpacity = 0.22;
      } else if (state === 'speaking') {
        spinSpeed = 0.72;
        particleSpeed = 0.65;
        const speechMod = Math.abs(Math.sin(elapsed * 9.5)) * 0.8 + Math.abs(Math.cos(elapsed * 5.2)) * 0.4;
        corePulse = 1.4 + speechMod;
        waveOpacity = 0.6;
      } else if (state === 'generating') {
        spinSpeed = 1.25;
        particleSpeed = 1.1;
        corePulse = 2.0 + Math.sin(elapsed * 6.5) * 0.6;
        waveOpacity = 0.4;
      }

      if (!isDragging && !prefersReducedMotion) {
        autoSpinY += dt * spinSpeed;
      }

      currentRotX = THREE.MathUtils.damp(currentRotX, targetRotX, 6, dt);
      currentRotY = THREE.MathUtils.damp(currentRotY, targetRotY + autoSpinY, 6, dt);

      heroGroup.rotation.x = currentRotX;
      heroGroup.rotation.y = currentRotY;
      heroGroup.position.y = prefersReducedMotion ? 0 : Math.sin(elapsed * 1.4) * 0.08;

      // Core crystal motion
      coreCrystal.rotation.y += dt * (spinSpeed * 1.8);
      coreCrystal.rotation.x = Math.sin(elapsed * 1.8) * 0.35;
      const coreScale = state === 'speaking' ? 1 + Math.sin(elapsed * 12) * 0.14 : 1 + Math.sin(elapsed * 2.5) * 0.06;
      coreCrystal.scale.setScalar(coreScale);

      // Rings motion
      ring1.rotation.z += dt * spinSpeed * 0.85;
      ring2.rotation.z -= dt * spinSpeed * 1.15;

      // Soundwave / listening rings
      for (let i = 0; i < waveRings.length; i++) {
        const w = waveRings[i];
        const phase = ((elapsed * (state === 'speaking' ? 1.4 : 0.85) + i / waveRings.length) % 1);
        const s = 0.85 + phase * 0.65;
        w.scale.setScalar(s);
        const mat = w.material as THREE.MeshBasicMaterial;
        mat.opacity = prefersReducedMotion ? 0 : waveOpacity * (1 - phase) * rgbScale;
        mat.color.setHex(state === 'speaking' ? 0xa78bfa : 0x22d3ee);
      }

      // Emissive color transitions by state
      if (state === 'listening') {
        _tmpColorA.setHex(0x06b6d4);
        _tmpColorB.setHex(0x38bdf8);
      } else if (state === 'thinking') {
        _tmpColorA.setHex(0x3b82f6);
        _tmpColorB.setHex(0x8b5cf6);
      } else if (state === 'speaking') {
        _tmpColorA.setHex(0x22d3ee);
        _tmpColorB.setHex(0xc084fc);
      } else if (state === 'generating') {
        _tmpColorA.setHex(0x8b5cf6);
        _tmpColorB.setHex(0x22d3ee);
      } else {
        _tmpColorA.setHex(0x06b6d4);
        _tmpColorB.setHex(0x8b5cf6);
      }

      conduitMat.emissive.copy(_tmpColorA);
      conduitMat.emissiveIntensity = corePulse * rgbScale;
      coreMat.emissive.copy(_tmpColorB);
      coreMat.emissiveIntensity = corePulse * 1.1 * rgbScale;
      prismMat.emissive.copy(_tmpColorA);
      prismMat.emissiveIntensity = 0.65 * corePulse * rgbScale;
      cyanLight.intensity = 3.2 * corePulse * rgbScale;
      violetLight.intensity = 3.2 * corePulse * rgbScale;

      // Update instanced orbital micro-nodes
      for (let i = 0; i < nodeCount; i++) {
        const angle = (i / nodeCount) * Math.PI * 2 + elapsed * spinSpeed * 0.7;
        const r = i % 2 === 0 ? 1.75 : 2.02;
        const tilt = i % 2 === 0 ? 0.55 : -0.45;
        _dummy.position.set(
          Math.cos(angle) * r,
          Math.sin(angle) * r * tilt,
          Math.sin(angle) * r * 0.65
        );
        _dummy.rotation.set(angle, angle * 0.5, 0);
        _dummy.scale.setScalar(state === 'thinking' ? 1.25 : 0.9);
        _dummy.updateMatrix();
        nodeInstanced.setMatrixAt(i, _dummy.matrix);
      }
      nodeInstanced.instanceMatrix.needsUpdate = true;

      // Update swirling floating particles
      const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        const a = baseAngles[i] + elapsed * particleSpeed * (0.6 + (i % 5) * 0.12);
        const r = baseRadii[i] + Math.sin(elapsed * 1.5 + i) * 0.12;
        posAttr.setXYZ(
          i,
          Math.cos(a) * r,
          baseY[i] + Math.sin(elapsed * 1.2 + i * 0.4) * 0.15,
          Math.sin(a) * r
        );
      }
      posAttr.needsUpdate = true;

      try {
        renderer.render(scene, camera);
      } catch {
        disposed = true;
        setWebglFailed(true);
        return;
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      canvasEl.removeEventListener('webglcontextlost', onContextLost);
      if (interactive) {
        canvasEl.removeEventListener('pointerdown', onPointerDown);
        canvasEl.removeEventListener('pointermove', onPointerMove);
        canvasEl.removeEventListener('pointerup', onPointerUp);
        canvasEl.removeEventListener('pointercancel', onPointerUp);
      }
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, [interactive]);

  return (
    <div
      data-testid="vexora-logo-3d"
      data-ai-state={aiState}
      className={`relative flex items-center justify-center select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      {rgbEffects !== 'off' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-4 rounded-full blur-3xl transition-opacity duration-500 ${
            aiState === 'listening'
              ? 'bg-cyan-500/35 opacity-95'
              : aiState === 'thinking'
                ? 'bg-blue-500/35 opacity-95'
                : aiState === 'speaking'
                  ? 'bg-violet-500/35 opacity-95'
                  : aiState === 'generating'
                    ? 'bg-purple-500/40 opacity-100'
                    : 'bg-cyan-500/20 opacity-75'
          } ${rgbEffects === 'subtle' ? 'opacity-40' : ''}`}
        />
      )}
      {webglFailed ? (
        <div className="flex flex-col items-center justify-center w-full h-full">
          <VexoraMark className="w-2/3 h-2/3" />
        </div>
      ) : (
        <div
          ref={mountRef}
          aria-label={`Interactive 3D VEXORA AI holographic core (${aiState} state)`}
          className="relative z-10 w-full h-full cursor-grab active:cursor-grabbing"
        />
      )}
    </div>
  );
};
