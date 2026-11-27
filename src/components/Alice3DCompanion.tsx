import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ThemeId } from '../types';

interface Alice3DCompanionProps {
  theme?: ThemeId;
  compact?: boolean;
  className?: string;
}

const THEME_PALETTES: Record<
  ThemeId,
  {
    body: number;
    accent: number;
    secondary: number;
    visor: number;
    eye: number;
    cheek: number;
    rim: number;
  }
> = {
  cute: {
    body: 0xfff7fc,
    accent: 0xff7eb3,
    secondary: 0xb794f6,
    visor: 0x261a3b,
    eye: 0x7ef9ff,
    cheek: 0xff8fab,
    rim: 0xffb3d9,
  },
  romantic: {
    body: 0xfff5f8,
    accent: 0xd94c7a,
    secondary: 0xc8a2c8,
    visor: 0x331826,
    eye: 0xffc2d6,
    cheek: 0xff85a1,
    rim: 0xffb6c1,
  },
  cyber: {
    body: 0x1a254d,
    accent: 0x00f0ff,
    secondary: 0x00ff88,
    visor: 0x060b1f,
    eye: 0x00f0ff,
    cheek: 0x00ff88,
    rim: 0x00f0ff,
  },
  professional: {
    body: 0xeff4ff,
    accent: 0x3b82f6,
    secondary: 0x818cf8,
    visor: 0x111827,
    eye: 0x60a5fa,
    cheek: 0xf472b6,
    rim: 0x93c5fd,
  },
};

export const Alice3DCompanion: React.FC<Alice3DCompanionProps> = ({
  theme = 'cute',
  compact = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const hopTriggerRef = useRef<number>(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer | null = null;
    let isSoftwareGl = false;

    try {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) {
        setWebglUnavailable(true);
        return;
      }
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);

      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = Math.max(container.clientWidth, compact ? 150 : 240);
    const height = Math.max(container.clientHeight, compact ? 150 : 240);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);

    container.innerHTML = '';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.cursor = 'pointer';
    container.appendChild(renderer.domElement);

    const palette = THEME_PALETTES[theme] || THEME_PALETTES.cute;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 50);
    camera.position.set(0, 0.25, compact ? 4.3 : 4.5);
    camera.lookAt(0, 0.05, 0);

    // Three-point pastel studio lighting
    const hemiLight = new THREE.HemisphereLight(0xffffff, palette.secondary, 1.15);
    hemiLight.position.set(0, 5, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff8fc, 1.75);
    keyLight.position.set(3.2, 4.5, 4.2);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(palette.secondary, 0.75);
    fillLight.position.set(-4, 1.5, 2.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(palette.rim, 1.1);
    rimLight.position.set(0, 2.5, -4);
    scene.add(rimLight);

    // Disposables registry
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };

    // Materials (varied roughness, iridescence, & glass polish)
    const bodyMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: palette.body,
        roughness: 0.18,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        iridescence: 0.35,
        iridescenceIOR: 1.3,
      }),
    );
    const accentMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: palette.accent,
        roughness: 0.22,
        metalness: 0.08,
        clearcoat: 0.9,
        clearcoatRoughness: 0.12,
        iridescence: 0.25,
      }),
    );
    const secondaryMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: palette.secondary,
        roughness: 0.36,
        metalness: 0.12,
        clearcoat: 0.6,
      }),
    );
    const visorMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: palette.visor,
        roughness: 0.08,
        metalness: 0.25,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        iridescence: 0.5,
      }),
    );
    const eyeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: palette.eye,
        emissive: palette.eye,
        emissiveIntensity: 1.45,
        roughness: 0.12,
      }),
    );
    const cheekMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: palette.cheek,
        emissive: palette.cheek,
        emissiveIntensity: 0.32,
        roughness: 0.65,
      }),
    );
    const goldGemMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xffd166,
        emissive: 0xffb703,
        emissiveIntensity: 0.42,
        roughness: 0.14,
        metalness: 0.55,
        clearcoat: 1.0,
        iridescence: 0.7,
      }),
    );

    // Composite Companion Root Group
    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // Head Group (tracks cursor smoothly)
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.38, 0);
    rootGroup.add(headGroup);

    // 1. Primary sculpted head (soft squished sphere)
    const headGeo = trackGeo(new THREE.SphereGeometry(0.76, 36, 28));
    const headMesh = new THREE.Mesh(headGeo, bodyMat);
    headMesh.scale.set(1.12, 0.94, 0.96);
    headGroup.add(headMesh);

    // 2. Glossy dark visor faceplate
    const visorGeo = trackGeo(new THREE.SphereGeometry(0.63, 32, 24));
    const visorMesh = new THREE.Mesh(visorGeo, visorMat);
    visorMesh.scale.set(1.06, 0.72, 0.58);
    visorMesh.position.set(0, -0.02, 0.42);
    headGroup.add(visorMesh);

    // 3 & 4. Expressive glowing eyes (scale Y animates for blink)
    const eyeGeo = trackGeo(new THREE.CapsuleGeometry(0.068, 0.09, 8, 16));
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.23, 0.03, 0.77);
    leftEye.rotation.z = 0.06;
    headGroup.add(leftEye);

    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.23, 0.03, 0.77);
    rightEye.rotation.z = -0.06;
    headGroup.add(rightEye);

    // Cute tiny happy smile arc
    const smileGeo = trackGeo(new THREE.TorusGeometry(0.085, 0.02, 12, 24, Math.PI * 0.75));
    const smileMesh = new THREE.Mesh(smileGeo, eyeMat);
    smileMesh.position.set(0, -0.08, 0.77);
    smileMesh.rotation.z = Math.PI + Math.PI * 0.125;
    headGroup.add(smileMesh);

    // 5 & 6. Rosy cheek blushes
    const cheekGeo = trackGeo(new THREE.SphereGeometry(0.085, 16, 16));
    const leftCheek = new THREE.Mesh(cheekGeo, cheekMat);
    leftCheek.scale.set(1.3, 0.75, 0.4);
    leftCheek.position.set(-0.39, -0.1, 0.67);
    headGroup.add(leftCheek);

    const rightCheek = new THREE.Mesh(cheekGeo, cheekMat);
    rightCheek.scale.set(1.3, 0.75, 0.4);
    rightCheek.position.set(0.39, -0.1, 0.67);
    headGroup.add(rightCheek);

    // 7 & 8. Kawaii headphone ear-pods + cute kitty/bunny ear tips
    const earCupGeo = trackGeo(new THREE.CylinderGeometry(0.23, 0.23, 0.14, 24));
    const leftCup = new THREE.Mesh(earCupGeo, accentMat);
    leftCup.rotation.z = Math.PI / 2;
    leftCup.position.set(-0.85, 0.02, 0);
    headGroup.add(leftCup);

    const rightCup = new THREE.Mesh(earCupGeo, accentMat);
    rightCup.rotation.z = Math.PI / 2;
    rightCup.position.set(0.85, 0.02, 0);
    headGroup.add(rightCup);

    // Headband arch
    const bandGeo = trackGeo(new THREE.TorusGeometry(0.84, 0.065, 16, 36, Math.PI));
    const bandMesh = new THREE.Mesh(bandGeo, secondaryMat);
    bandMesh.position.set(0, 0.03, 0);
    headGroup.add(bandMesh);

    // Cute rounded cat/bunny ear accents on top of headband
    const earTipGeo = trackGeo(new THREE.ConeGeometry(0.16, 0.34, 20));
    const leftEarTip = new THREE.Mesh(earTipGeo, accentMat);
    leftEarTip.position.set(-0.56, 0.72, 0.02);
    leftEarTip.rotation.z = 0.42;
    headGroup.add(leftEarTip);

    const rightEarTip = new THREE.Mesh(earTipGeo, accentMat);
    rightEarTip.position.set(0.56, 0.72, 0.02);
    rightEarTip.rotation.z = -0.42;
    headGroup.add(rightEarTip);

    // 9. Sculpted rounded floating body pod
    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, -0.66, 0);
    rootGroup.add(torsoGroup);

    const torsoGeo = trackGeo(new THREE.CapsuleGeometry(0.38, 0.28, 12, 24));
    const torsoMesh = new THREE.Mesh(torsoGeo, bodyMat);
    torsoMesh.scale.set(1.05, 0.95, 0.9);
    torsoGroup.add(torsoMesh);

    // Chest collar trim + glowing gem core
    const collarGeo = trackGeo(new THREE.TorusGeometry(0.32, 0.045, 12, 28));
    const collarMesh = new THREE.Mesh(collarGeo, secondaryMat);
    collarMesh.rotation.x = Math.PI / 2;
    collarMesh.position.set(0, 0.26, 0);
    torsoGroup.add(collarMesh);

    const gemGeo = trackGeo(new THREE.OctahedronGeometry(0.11, 0));
    const gemMesh = new THREE.Mesh(gemGeo, goldGemMat);
    gemMesh.position.set(0, 0.04, 0.36);
    torsoGroup.add(gemMesh);

    // 10 & 11. Floating pill hands
    const handGeo = trackGeo(new THREE.CapsuleGeometry(0.11, 0.16, 10, 16));
    const leftHand = new THREE.Mesh(handGeo, accentMat);
    leftHand.position.set(-0.62, -0.02, 0.14);
    leftHand.rotation.z = 0.45;
    leftHand.rotation.x = -0.25;
    torsoGroup.add(leftHand);

    const rightHand = new THREE.Mesh(handGeo, accentMat);
    rightHand.position.set(0.62, -0.02, 0.14);
    rightHand.rotation.z = -0.45;
    rightHand.rotation.x = -0.25;
    torsoGroup.add(rightHand);

    // 12. Tilted pastel orbit ring + floating star charms
    const orbitGroup = new THREE.Group();
    rootGroup.add(orbitGroup);

    const haloGeo = trackGeo(new THREE.TorusGeometry(1.22, 0.022, 12, 48));
    const haloMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: palette.secondary,
        emissive: palette.secondary,
        emissiveIntensity: 0.35,
        roughness: 0.25,
        transparent: true,
        opacity: 0.72,
      }),
    );
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.rotation.x = Math.PI / 2.4;
    haloMesh.rotation.y = -0.24;
    orbitGroup.add(haloMesh);

    const starGeo = trackGeo(new THREE.OctahedronGeometry(0.085, 0));
    const star1 = new THREE.Mesh(starGeo, goldGemMat);
    star1.position.set(1.18, 0.38, 0.2);
    orbitGroup.add(star1);

    const star2 = new THREE.Mesh(starGeo, accentMat);
    star2.scale.setScalar(0.8);
    star2.position.set(-1.14, -0.22, -0.15);
    orbitGroup.add(star2);

    // Pointer tracking & click hop
    const targetLook = { x: 0, y: 0 };
    const handlePointerMove = (ev: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((ev.clientY - rect.top) / rect.height) * 2 - 1;
      targetLook.x = THREE.MathUtils.clamp(nx, -1, 1);
      targetLook.y = THREE.MathUtils.clamp(ny, -1, 1);
    };
    const handlePointerLeave = () => {
      targetLook.x = 0;
      targetLook.y = 0;
    };
    const handleClick = () => {
      hopTriggerRef.current = 1.0;
    };

    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerleave', handlePointerLeave);
    container.addEventListener('click', handleClick);

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglUnavailable(true);
    };
    const handleContextRestored = () => {
      setWebglUnavailable(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const resizeObserver = new ResizeObserver(() => {
      if (!renderer || !container) return;
      const w = Math.max(container.clientWidth, 120);
      const h = Math.max(container.clientHeight, 120);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    const clock = new THREE.Clock();
    let rafId = 0;
    let disposed = false;

    const renderFrame = () => {
      if (disposed || !renderer) return;
      const delta = Math.min(clock.getDelta(), 0.05);
      const t = clock.getElapsedTime();

      if (!prefersReducedMotion) {
        // Gentle float
        const floatY = Math.sin(t * 2.1) * 0.085;
        let hopOffset = 0;
        if (hopTriggerRef.current > 0.001) {
          hopOffset = Math.sin(hopTriggerRef.current * Math.PI) * 0.34;
          rootGroup.rotation.y += delta * 9.5 * hopTriggerRef.current;
          hopTriggerRef.current = Math.max(0, hopTriggerRef.current - delta * 1.65);
        } else {
          rootGroup.rotation.y = THREE.MathUtils.lerp(rootGroup.rotation.y, 0, delta * 5);
        }

        rootGroup.position.y = floatY + hopOffset;

        // Smooth pointer gaze
        headGroup.rotation.y = THREE.MathUtils.lerp(
          headGroup.rotation.y,
          targetLook.x * 0.38,
          delta * 6,
        );
        headGroup.rotation.x = THREE.MathUtils.lerp(
          headGroup.rotation.x,
          targetLook.y * 0.24,
          delta * 6,
        );

        // Cute periodic blink every ~3.4s
        const blinkCycle = t % 3.4;
        const blinkScale =
          blinkCycle > 3.22 ? Math.max(0.12, Math.abs(Math.cos((blinkCycle - 3.22) * 18))) : 1;
        leftEye.scale.y = blinkScale;
        rightEye.scale.y = blinkScale;

        // Playful hand wave + spinning chest gem + orbiting stars
        leftHand.position.y = -0.02 + Math.sin(t * 2.4 + 0.5) * 0.06;
        rightHand.position.y = -0.02 + Math.cos(t * 2.4) * 0.06;
        gemMesh.rotation.y = t * 1.4;
        orbitGroup.rotation.y = t * 0.45;
        star1.rotation.y = t * 1.8;
        star1.rotation.x = t * 1.1;
        star2.rotation.y = -t * 1.6;
      }

      renderer.render(scene, camera);
      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      container.removeEventListener('click', handleClick);
      if (renderer) {
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
        renderer.dispose();
      }
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    };
  }, [theme, compact]);

  if (webglUnavailable) {
    return (
      <div
        className={`flex items-center justify-center rounded-3xl ${className}`}
        style={{
          background:
            'radial-gradient(circle at 35% 30%, rgba(255, 143, 177, 0.28), rgba(183, 148, 246, 0.2))',
        }}
      >
        <img
          src="/src/assets/images/alice_companion_avatar_1795753396194.jpg"
          alt="ALICE 3D Companion"
          referrerPolicy="no-referrer"
          className="w-28 h-28 rounded-full object-cover shadow-lg"
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      title="Tap ALICE to say hi!"
      aria-label="Interactive 3D ALICE Companion"
      className={`relative select-none ${className}`}
    />
  );
};
