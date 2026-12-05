/**
 * Space icons drawn on canvas (TDD §10.4). Original glyphs only (no reference-game icons).
 */
import type { SpaceType } from '../../board/types';
import { SPACE_COLORS } from '../../config/palette';

const S = 256;

function base(ctx: CanvasRenderingContext2D, fill: string, ring = 'rgba(255,255,255,0.55)') {
  ctx.clearRect(0, 0, S, S);
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  // soft stripes like the concept's discs
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = '#ffffff';
  for (let i = -S; i < S * 2; i += 26) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 12, 0);
    ctx.lineTo(i + 12 - S, S);
    ctx.lineTo(i - S, S);
    ctx.fill();
  }
  ctx.restore();
  ctx.lineWidth = 14;
  ctx.strokeStyle = ring;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 16, 0, Math.PI * 2);
  ctx.stroke();
}

function glyph(ctx: CanvasRenderingContext2D, text: string, size = 140, color = '#ffffff') {
  ctx.fillStyle = color;
  ctx.font = `900 ${size}px "Fredoka", "Arial Rounded MT Bold", "Arial Black", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.strokeText(text, S / 2, S / 2 + 8);
  ctx.fillText(text, S / 2, S / 2 + 8);
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, points = 5, inner = 0.45) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rr = i % 2 === 0 ? r : r * inner;
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
}

function clover(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#ffffff';
  const c = S / 2;
  for (const [dx, dy] of [
    [0, -30],
    [30, 0],
    [0, 30],
    [-30, 0],
  ] as const) {
    ctx.beginPath();
    ctx.arc(c + dx, c + dy - 8, 30, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillRect(c - 5, c + 20, 10, 46);
}

function bolt(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#FFE14D';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.beginPath();
  const pts: [number, number][] = [
    [150, 40],
    [86, 140],
    [126, 140],
    [104, 216],
    [176, 104],
    [134, 104],
  ];
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
}

function spikes(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#E8EDF2';
  for (let i = 0; i < 4; i++) {
    const x = 58 + i * 36;
    ctx.beginPath();
    ctx.moveTo(x, 170);
    ctx.lineTo(x + 18, 80);
    ctx.lineTo(x + 36, 170);
    ctx.fill();
  }
  ctx.fillRect(50, 166, 156, 16);
}

function ghost(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(110, 112, 46, Math.PI, 0);
  ctx.lineTo(156, 170);
  for (let i = 0; i < 4; i++) ctx.lineTo(156 - 11.5 * (2 * i + 1), i % 2 ? 170 : 158);
  ctx.lineTo(64, 170);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2b6b3a';
  ctx.beginPath();
  ctx.arc(96, 112, 7, 0, Math.PI * 2);
  ctx.arc(124, 112, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(168, 140, 44, 12);
  ctx.fillRect(184, 124, 12, 44);
}

function keyhole(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#5a3a1a';
  ctx.beginPath();
  ctx.arc(128, 108, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(112, 120);
  ctx.lineTo(144, 120);
  ctx.lineTo(154, 190);
  ctx.lineTo(102, 190);
  ctx.fill();
}

function bag(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#7a4a22';
  ctx.beginPath();
  ctx.ellipse(128, 150, 58, 52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(108, 80, 40, 30);
  ctx.fillStyle = '#FFC83D';
  ctx.beginPath();
  ctx.arc(128, 152, 24, 0, Math.PI * 2);
  ctx.fill();
}

export function drawSpaceIcon(type: SpaceType): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  switch (type) {
    case 'blue':
      base(ctx, SPACE_COLORS.blue);
      break;
    case 'red':
      base(ctx, SPACE_COLORS.red);
      glyph(ctx, '−', 120, 'rgba(255,255,255,0.85)');
      break;
    case 'event':
      base(ctx, SPACE_COLORS.green);
      glyph(ctx, '!', 160);
      break;
    case 'lucky':
      base(ctx, SPACE_COLORS.green);
      clover(ctx);
      break;
    case 'item':
      base(ctx, SPACE_COLORS.green);
      bolt(ctx);
      break;
    case 'duel':
      base(ctx, SPACE_COLORS.green);
      ghost(ctx);
      break;
    case 'hazard':
      base(ctx, SPACE_COLORS.hazard);
      spikes(ctx);
      break;
    case 'chance': {
      ctx.clearRect(0, 0, S, S);
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      star(ctx, S / 2, S / 2, 118, 12, 0.72);
      ctx.fillStyle = '#B92B3B';
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      glyph(ctx, '!?', 104);
      break;
    }
    case 'passing:star':
      base(ctx, SPACE_COLORS.passing, 'rgba(255,255,255,0.7)');
      star(ctx, S / 2, S / 2 + 4, 70);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      break;
    case 'passing:shop':
      base(ctx, SPACE_COLORS.passing, 'rgba(255,255,255,0.7)');
      bag(ctx);
      break;
    case 'passing:door':
      base(ctx, SPACE_COLORS.passing, 'rgba(255,255,255,0.7)');
      keyhole(ctx);
      break;
  }
  return c;
}

/** Icon as a data URL (HUD legends, debug). */
export function spaceIconUrl(type: SpaceType): string {
  return drawSpaceIcon(type).toDataURL();
}
