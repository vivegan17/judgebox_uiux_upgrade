import React, { useCallback, useRef } from 'react';
import * as THREE from 'three';

export type Button3DVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'tab'
  | 'nav'
  | 'chip'
  | 'fab'
  | 'icon'
  | 'card'
  | 'link';

// Reusable Three.js math scratch objects (zero allocations per pointer event)
const _vec = new THREE.Vector3();
const _euler = new THREE.Euler();
const _mat = new THREE.Matrix4();
const _lightDir = new THREE.Vector3(0.45, -0.55, 0.7).normalize();

function compute3DPose(el: HTMLElement, clientX: number, clientY: number, tiltDeg: number) {
  const rect = el.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / w) * 2 - 1));
  const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / h) * 2 - 1));

  const maxRad = THREE.MathUtils.degToRad(tiltDeg);
  _euler.set(-ny * maxRad, nx * maxRad, 0, 'XYZ');
  _mat.makeRotationFromEuler(_euler);
  _vec.set(0, 0, 1).applyMatrix4(_mat).normalize();

  // Compute dynamic rim reflection & directional specular intensity via Three.js dot product
  const spec = Math.max(0, Math.min(1, _vec.dot(_lightDir) * 0.65 + 0.35));
  const rx = THREE.MathUtils.radToDeg(_euler.x).toFixed(2);
  const ry = THREE.MathUtils.radToDeg(_euler.y).toFixed(2);
  const sx = (((nx + 1) * 0.5) * 100).toFixed(1);
  const sy = (((ny + 1) * 0.5) * 100).toFixed(1);
  const shx = (-nx * 4.5).toFixed(2);
  const shy = (-ny * 3.5).toFixed(2);

  el.style.setProperty('--btn-rx', `${rx}deg`);
  el.style.setProperty('--btn-ry', `${ry}deg`);
  el.style.setProperty('--btn-sx', `${sx}%`);
  el.style.setProperty('--btn-sy', `${sy}%`);
  el.style.setProperty('--btn-shx', `${shx}px`);
  el.style.setProperty('--btn-shy', `${shy}px`);
  el.style.setProperty('--btn-spec', spec.toFixed(3));
}

function reset3DPose(el: HTMLElement) {
  el.style.setProperty('--btn-rx', '0deg');
  el.style.setProperty('--btn-ry', '0deg');
  el.style.setProperty('--btn-sx', '50%');
  el.style.setProperty('--btn-sy', '20%');
  el.style.setProperty('--btn-shx', '0px');
  el.style.setProperty('--btn-shy', '0px');
  el.style.setProperty('--btn-spec', '0.5');
}

function use3DPointerHandlers(tiltDeg: number, disabled?: boolean) {
  const frameRef = useRef<number | null>(null);

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (disabled) return;
      const target = e.currentTarget;
      const x = e.clientX;
      const y = e.clientY;
      if (frameRef.current !== null) return;
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null;
        compute3DPose(target, x, y, tiltDeg);
      });
    },
    [tiltDeg, disabled]
  );

  const onPointerLeave = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    reset3DPose(e.currentTarget);
  }, []);

  return { onPointerMove, onPointerLeave };
}

export interface Button3DProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Button3DVariant;
  active?: boolean;
  tiltDeg?: number;
}

export function Button3D({
  variant = 'secondary',
  active = false,
  tiltDeg,
  className = '',
  type = 'button',
  disabled,
  children,
  onPointerMove,
  onPointerLeave,
  ...rest
}: Button3DProps) {
  const resolvedTilt = tiltDeg ?? (variant === 'card' ? 6.5 : variant === 'fab' ? 12 : variant === 'link' ? 4 : 9.5);
  const handlers = use3DPointerHandlers(resolvedTilt, disabled);

  const classes = [
    'btn-3d',
    `btn-3d-${variant}`,
    active ? 'is-active' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      className={classes}
      onPointerMove={(e) => {
        handlers.onPointerMove(e);
        onPointerMove?.(e);
      }}
      onPointerLeave={(e) => {
        handlers.onPointerLeave(e);
        onPointerLeave?.(e);
      }}
    >
      <span className="btn-3d-face">{children}</span>
    </button>
  );
}

export interface AnchorButton3DProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  variant?: 'nav' | 'secondary' | 'ghost' | 'link';
  active?: boolean;
  tiltDeg?: number;
}

export function AnchorButton3D({
  variant = 'nav',
  active = false,
  tiltDeg = 8.5,
  className = '',
  children,
  onPointerMove,
  onPointerLeave,
  ...rest
}: AnchorButton3DProps) {
  const handlers = use3DPointerHandlers(tiltDeg, false);

  const classes = [
    'btn-3d',
    `btn-3d-${variant}`,
    active ? 'is-active' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <a
      {...rest}
      className={classes}
      onPointerMove={(e) => {
        handlers.onPointerMove(e);
        onPointerMove?.(e);
      }}
      onPointerLeave={(e) => {
        handlers.onPointerLeave(e);
        onPointerLeave?.(e);
      }}
    >
      <span className="btn-3d-face">{children}</span>
    </a>
  );
}
