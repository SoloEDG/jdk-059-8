import type { LockId, Vec2, WidthSample } from './types';

/** 投影字卡（投影机源画面，像素等宽） */
export const PATTERN_W = 1200;
export const PATTERN_H = 600;
export const STROKE_PX = 7;
export const CAP_PROBE_PX = 4;

export const RULE_X0 = 170;
export const RULE_X1 = 1030;
export const RULE_YS = [172, 224, 276, 328, 380, 432];
/** 主基准线 R3：两端即 epL / epR 锁定点 */
export const MAIN_RULE_INDEX = 2;
export const MAIN_Y = RULE_YS[MAIN_RULE_INDEX];

export const TITLE_TEXT = '线宽一致性校验字卡';
export const SUB_TEXT = '等像素投影 · 斜拉 · 褶皱 · 席位实测';
export const CAPTION_Y = 522;
export const CAPTION_TEXT = '小字锁定 · 端点对齐 A—B · 0123456789';

export type RuleKind = 'h' | 'v' | 'caption';
export interface RuleSpec {
  id: string;
  label: string;
  kind: RuleKind;
  /** 水平线 */
  y?: number;
  x0?: number;
  x1?: number;
  /** 垂直线 */
  x?: number;
  y0?: number;
  y1?: number;
  px: number;
}

export const RULES: RuleSpec[] = [
  ...RULE_YS.map((y, i): RuleSpec => ({
    id: 'R' + (i + 1), label: 'L' + (i + 1), kind: 'h', y, x0: RULE_X0, x1: RULE_X1, px: STROKE_PX,
  })),
  { id: 'V1', label: 'V1', kind: 'v', x: 330, y0: 158, y1: 446, px: STROKE_PX },
  { id: 'V2', label: 'V2', kind: 'v', x: 870, y0: 158, y1: 446, px: STROKE_PX },
  { id: 'CAP', label: '小字', kind: 'caption', y: CAPTION_Y, x0: 300, x1: 900, px: CAP_PROBE_PX },
];

/** 锁定元素在字卡源画面中的归一化锚点（v 为画布 y 向下） */
export const LOCK_ANCHORS: Record<LockId, Vec2> = {
  epL: { u: RULE_X0 / PATTERN_W, v: MAIN_Y / PATTERN_H },
  epR: { u: RULE_X1 / PATTERN_W, v: MAIN_Y / PATTERN_H },
  caption: { u: 0.5, v: CAPTION_Y / PATTERN_H },
};

export interface SegmentAdjust {
  frac: number;
  cEff: number;
  bUsed: number;
}
export type PatternAdjust = Record<string, SegmentAdjust[]>;

/** 从分析测点构造字卡烘焙参数 */
export function adjustFromSamples(samples: WidthSample[]): PatternAdjust {
  const out: PatternAdjust = {};
  for (const s of samples) {
    if (s.kind === 'caption') continue;
    (out[s.ruleId] ??= []).push({ frac: s.frac, cEff: s.cEff, bUsed: s.bUsed });
  }
  for (const list of Object.values(out)) list.sort((a, b) => a.frac - b.frac);
  return out;
}

function factorAt(list: SegmentAdjust[] | undefined, frac: number, key: 'cEff' | 'bUsed', fallback: number): number {
  if (!list || list.length === 0) return fallback;
  if (frac <= list[0].frac) return list[0][key];
  const last = list[list.length - 1];
  if (frac >= last.frac) return last[key];
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1];
    if (frac >= a.frac && frac <= b.frac) {
      const t = (frac - a.frac) / Math.max(1e-6, b.frac - a.frac);
      return a[key] + (b[key] - a[key]) * t;
    }
  }
  return fallback;
}

const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';

export function paintTestPattern(canvas: HTMLCanvasElement, adjust?: PatternAdjust): void {
  if (canvas.width !== PATTERN_W || canvas.height !== PATTERN_H) {
    canvas.width = PATTERN_W;
    canvas.height = PATTERN_H;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, PATTERN_W, PATTERN_H);
  ctx.textBaseline = 'middle';

  // 标题与说明（真实字样）
  ctx.fillStyle = '#fff1e2';
  ctx.font = `700 46px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(TITLE_TEXT, PATTERN_W / 2, 66);
  ctx.fillStyle = '#cbb4a4';
  ctx.font = `400 23px ${FONT}`;
  ctx.fillText(SUB_TEXT, PATTERN_W / 2, 112);

  for (const rule of RULES) {
    const segs = adjust?.[rule.id];
    if (rule.kind === 'caption') {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = `600 26px ${FONT}`;
      ctx.fillStyle = '#ffd9b6';
      ctx.shadowColor = 'rgba(255,170,110,.55)';
      ctx.shadowBlur = 6;
      ctx.fillText(CAPTION_TEXT, PATTERN_W / 2, rule.y!);
      ctx.restore();
      continue;
    }
    // 标签
    ctx.save();
    ctx.font = `600 20px "Space Mono",monospace`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e8b48c';
    const labelX = rule.kind === 'h' ? rule.x0! - 26 : rule.x! - 22;
    const labelY = rule.kind === 'h' ? rule.y! : rule.y0! - 14;
    ctx.fillText(rule.label, labelX, labelY);
    ctx.restore();

    ctx.lineCap = 'butt';
    if (rule.kind === 'h') {
      const x0 = rule.x0!, x1 = rule.x1!, y = rule.y!;
      const stations = segs && segs.length ? segs : [{ frac: 0, cEff: 1, bUsed: 1 }, { frac: 1, cEff: 1, bUsed: 1 }];
      for (let k = 0; k < stations.length - 1; k++) {
        const a = stations[k], b = stations[k + 1];
        const f0 = a.frac, f1 = b.frac;
        const c = (a.cEff + b.cEff) / 2;
        const br = (a.bUsed + b.bUsed) / 2;
        ctx.strokeStyle = '#ffe7cf';
        ctx.lineWidth = Math.max(1.5, rule.px * c);
        ctx.globalAlpha = Math.min(1, Math.max(0.32, 0.42 + 0.38 * br));
        ctx.shadowColor = 'rgba(255,214,170,.8)';
        ctx.shadowBlur = br > 1.05 ? 7 * Math.min(1.6, br - 1) : 0;
        ctx.beginPath();
        ctx.moveTo(x0 + (x1 - x0) * f0, y);
        ctx.lineTo(x0 + (x1 - x0) * f1, y);
        ctx.stroke();
      }
      // 端点锁定刻度（主基准线）
      if (rule.id === 'R3') {
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#ff9d6c';
        ctx.lineWidth = 3;
        for (const x of [x0, x1]) {
          ctx.beginPath();
          ctx.moveTo(x, y - 16);
          ctx.lineTo(x, y + 16);
          ctx.stroke();
        }
      }
    } else {
      const x = rule.x!, y0 = rule.y0!, y1 = rule.y1!;
      const stations = segs && segs.length ? segs : [{ frac: 0, cEff: 1, bUsed: 1 }, { frac: 1, cEff: 1, bUsed: 1 }];
      for (let k = 0; k < stations.length - 1; k++) {
        const a = stations[k], b = stations[k + 1];
        const c = (a.cEff + b.cEff) / 2;
        const br = (a.bUsed + b.bUsed) / 2;
        ctx.strokeStyle = '#dfe8ff';
        ctx.lineWidth = Math.max(1.5, rule.px * c);
        ctx.globalAlpha = Math.min(1, Math.max(0.32, 0.42 + 0.38 * br));
        ctx.shadowColor = 'rgba(180,205,255,.8)';
        ctx.shadowBlur = br > 1.05 ? 7 * Math.min(1.6, br - 1) : 0;
        ctx.beginPath();
        ctx.moveTo(x, y0 + (y1 - y0) * a.frac);
        ctx.lineTo(x, y0 + (y1 - y0) * b.frac);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

/** 供测量使用：某规则在 frac 处的源线宽倍率（与绘制一致的插值） */
export function adjustFactor(adjust: PatternAdjust | undefined, ruleId: string, frac: number, key: 'cEff' | 'bUsed', fallback = 1): number {
  return factorAt(adjust?.[ruleId], frac, key, fallback);
}
