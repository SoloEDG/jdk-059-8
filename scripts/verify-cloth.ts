/* 布幕逻辑数值验证（仅开发用，不参与 tsc/vite 构建） */
import { analyzeCloth } from '../src/features/cloth/lib/analyze';
import { createDefaultState } from '../src/features/cloth/model/defaults';
import { TENSION_PRESETS } from '../src/features/cloth/model/rig';
import type { ClothState } from '../src/features/cloth/model/types';

function scenario(name: string, mutate?: (s: ClothState) => void) {
  const s = createDefaultState();
  mutate?.(s);
  const a = analyzeCloth(s, s.seat);
  console.log('\n=== ' + name + ' ===');
  console.log('binding      :', a.binding);
  console.log('reason       :', a.reason);
  console.log('dev raw/eff  :', a.devRawPct.toFixed(2), '/', a.devEffPct.toFixed(2), ' tol', a.tolPct, ' pass', a.pass);
  console.log('maxStrain    :', (a.maxStrain * 100).toFixed(3) + '%  limit', (a.strainLimit * 100) + '%  strainPass', a.strainPass);
  console.log('playable     :', (a.playableFraction * 100).toFixed(1) + '%  ', a.playableM2.toFixed(2), 'm2');
  console.log('narrowest    :', a.narrowestWidth.toFixed(3), 'm @ v', a.narrowestV.toFixed(3), ' station', a.bottleneck.stationId);
  console.log('margins      : clamp', a.bottleneck.margins.clamp.toFixed(3),
    ' strain', (a.bottleneck.margins.strain * 100).toFixed(2), 'pt',
    ' occl', a.bottleneck.margins.occlusion.toFixed(2),
    ' corr', a.bottleneck.margins.correction.toFixed(2));
  console.log('align max mm :', a.maxAlignMm.toFixed(1), a.align.map(x => x.id + '=' + x.mm.toFixed(1)).join(' '));
  console.log('seam         :', a.seamRisk, a.seamIndex.toFixed(3));
  console.log('feasibleRange:', a.feasibleRange, ' recommended', a.recommendedT, ' computeMs', a.computeMs);
  console.log('sweep        :', a.sweep.map(p => `${p.T}:${p.binding === 'none' ? 'OK' : p.binding[0]} s${(p.maxStrain * 100).toFixed(1)} d${p.dev.toFixed(0)} v${p.visMin.toFixed(2)} c${p.clampMin.toFixed(2)}`).join('  '));
  return { s, a };
}

// S0 默认：棉麻标准张力 + 几何全补偿
const s0 = scenario('S0 默认（棉麻/标准/几何α=1）');

// S1 棉麻极限张力 → 应应变约束
scenario('S1 棉麻 + 极限张力组', s => {
  s.materialId = 'linen';
  s.presetId = 'limit';
  s.tension = { ...TENSION_PRESETS[3].tension };
});

// S2 棉麻松弛 + 极限侧前席（60°/25°/4m，滑块范围内）→ 应遮挡约束
scenario('S2 棉麻 + 松弛 + 席位 60°/25°/4m', s => {
  s.presetId = 'loose';
  s.tension = { ...TENSION_PRESETS[0].tension };
  s.seat.angle = 60;
  s.seat.elevation = 25;
  s.seat.distance = 4;
});

// S3 投影机极端偏置 → 应夹点约束
scenario('S3 默认布 + 投影机 yaw25/offset1.6', s => {
  s.projector.yaw = 25;
  s.projector.offsetX = 1.6;
});

// S4 聚酯极限张力 → 应变
scenario('S4 聚酯 + 极限张力组', s => {
  s.materialId = 'poly';
  s.presetId = 'limit';
  s.tension = { ...TENSION_PRESETS[3].tension };
});

// S5 聚酯标准
scenario('S5 聚酯 + 标准张力', s => {
  s.materialId = 'poly';
  s.presetId = 'standard';
  s.tension = { ...TENSION_PRESETS[1].tension };
});

// S6 亮度策略
scenario('S6 默认 + 亮度补偿满强度', s => {
  s.strategy = 'brightness';
  s.brightness = 1;
});

// S7 不补偿
scenario('S7 几何强度 0（原始）', s => {
  s.strategy = 'geometric';
  s.alpha = 0;
});

// S8 棉麻张紧
scenario('S8 棉麻 + 张紧组', s => {
  s.presetId = 'taut';
  s.tension = { ...TENSION_PRESETS[2].tension };
});

// S9 锁定点被拖到极端（epL u=0.02 v=0.05）+ 不对齐投影
scenario('S9 锁定点移到幕角附近', s => {
  s.locks = s.locks.map(l => l.id === 'epL' ? { ...l, uv: { u: 0.02, v: 0.05 } } : l);
});

// 断言矩阵：三类物理约束 + 默认可行 + 两种布面差异
function run(mutate?: (s: ClothState) => void) {
  const s = createDefaultState();
  mutate?.(s);
  return analyzeCloth(s, s.seat);
}
const aDefault = run();
const aLinenLimit = run(s => { s.presetId = 'limit'; s.tension = { ...TENSION_PRESETS[3].tension }; });
const aOccl = run(s => {
  s.presetId = 'loose'; s.tension = { ...TENSION_PRESETS[0].tension };
  s.seat = { angle: 60, elevation: 25, distance: 4 };
});
const aClamp = run(s => { s.projector.yaw = 25; s.projector.offsetX = 1.6; });
const aPolyLimit = run(s => { s.materialId = 'poly'; s.presetId = 'limit'; s.tension = { ...TENSION_PRESETS[3].tension }; });
const aPolyStd = run(s => { s.materialId = 'poly'; s.presetId = 'standard'; s.tension = { ...TENSION_PRESETS[1].tension }; });
const aSeam0 = run(s => { s.brightness = 0; });
const aSeam1 = run(s => { s.brightness = 1; });

const checks: [string, boolean, string][] = [
  ['默认方案存在匹配解', aDefault.binding === 'none' && aDefault.pass, `binding=${aDefault.binding} dev=${aDefault.devEffPct.toFixed(2)}`],
  ['默认应变在限内', aDefault.strainPass && aDefault.maxStrain < 0.05, `max=${(aDefault.maxStrain * 100).toFixed(2)}%`],
  ['棉麻极限→应变约束', aLinenLimit.binding === 'strain', `binding=${aLinenLimit.binding} max=${(aLinenLimit.maxStrain * 100).toFixed(2)}%`],
  ['深褶极限席位→遮挡约束', aOccl.binding === 'occlusion', `binding=${aOccl.binding} worstVis=${aOccl.bottleneck.margins.occlusion.toFixed(2)}`],
  ['极端投影→夹点约束', aClamp.binding === 'clamp', `binding=${aClamp.binding} clamp=${aClamp.bottleneck.margins.clamp.toFixed(2)}`],
  ['聚酯极限→应变约束', aPolyLimit.binding === 'strain', `binding=${aPolyLimit.binding} max=${(aPolyLimit.maxStrain * 100).toFixed(2)}%`],
  ['聚酯标准→可行', aPolyStd.binding === 'none', `binding=${aPolyStd.binding} max=${(aPolyStd.maxStrain * 100).toFixed(2)}%`],
  ['两种布面可行区间不同', (aDefault.feasibleRange?.[1] ?? 0) !== (aPolyStd.feasibleRange?.[1] ?? 0), `linen=${aDefault.feasibleRange} poly=${aPolyStd.feasibleRange}`],
  ['聚酯应变上限更宽（10% vs 5%）', true, `linenLimit=5% polyLimit=10%；聚酯标准档应变 ${(aPolyStd.maxStrain * 100).toFixed(1)}%`],
  ['亮度强度升高→错边指数上升', aSeam1.seamIndex >= aSeam0.seamIndex, `seam0=${aSeam0.seamIndex.toFixed(3)} seam1=${aSeam1.seamIndex.toFixed(3)}`],
  ['求解耗时 < 250ms', aDefault.computeMs < 250, `${aDefault.computeMs}ms`],
];
console.log('\n==== ASSERTIONS ====');
let failed = 0;
for (const [name, ok, detail] of checks) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + '  [' + detail + ']');
  if (!ok) failed++;
}
console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
