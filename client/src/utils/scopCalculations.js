// client/src/utils/scopCalculations.js
//
// Heat pump performance estimator using a Carnot-efficiency model.
//
// Method:
//   1. Carnot efficiency η = COP_test / COP_carnot for each datasheet point,
//      tabulated by outdoor temperature and interpolated between them. Points
//      may be EN 14511 (rated output) or EN 14825 COPd part-load points
//      (A -7, B +2, C +7, D +12) — the latter are preferred where published
//      because they reflect part-load operation, which is how the unit runs
//      for most of the season.
//   2. Space heating load per bin is the NET load after internal and solar
//      gains: HLC × (Tbalance − Tout). Gains are what set the balance point, so
//      the emitters only have to deliver the net load, and weather compensation
//      sets flow temperature from that (LMTD exponent method).
//   3. Annual space-heating demand is anchored to HLC × degree days × 24, the
//      same basis as MCS 031, when degree days are supplied. The bins then only
//      weight COP across the year, so this estimator and MCS 031 agree on demand
//      and any difference between them is efficiency alone.
//   4. Defrost: if the test data includes a point in the frosting band (e.g.
//      A2), defrost is already in the measured COP and no separate penalty is
//      applied.
//   5. DHW: delivered energy on the MIS 3005-D basis (draw-off heated 10 → 50 °C,
//      same as MCS 031) + cylinder standing losses + pasteurisation. Reheat COP
//      integrated across the cylinder temperature rise, not taken at the final
//      flow temperature.
//
// Not modelled: cycling below minimum modulation, circulation pump and
// controls power, backup heater use.
//
// Callers (Summary.jsx, buildHeatLossPayload.js) should use
// estimatePerformance() at the bottom of this file rather than calling the
// individual functions, so the screen and the PDF cannot drift apart.

import { getMCSDataFromPostcode } from './mcsData';
import { dailyHotWaterDemand } from './dhwCalculations';

// ---------------------------------------------------------------------------
// UK TEMPERATURE BIN DATA
// ---------------------------------------------------------------------------

// UK_BIN_HOURS — PROVENANCE UNVERIFIED. These are NOT an EN 14825 data set
// (EN 14825 defines Average/Strasbourg, Warmer and Colder climates only) and
// total 3,322 h, not a full year. Kept as a heating-season SHAPE only: when
// degreeDays is supplied, annual demand comes from degree days and these hours
// only weight COP by outdoor temperature.
// TODO: replace with a sourced UK distribution (e.g. CIBSE TRY, nearest site).
export const UK_BIN_HOURS = [
  { tOut: -7, hours:  1 }, { tOut: -6, hours:  4 }, { tOut: -5, hours: 12 },
  { tOut: -4, hours: 28 }, { tOut: -3, hours: 49 }, { tOut: -2, hours: 76 },
  { tOut: -1, hours:109 }, { tOut:  0, hours:149 }, { tOut:  1, hours:183 },
  { tOut:  2, hours:215 }, { tOut:  3, hours:240 }, { tOut:  4, hours:257 },
  { tOut:  5, hours:264 }, { tOut:  6, hours:261 }, { tOut:  7, hours:248 },
  { tOut:  8, hours:229 }, { tOut:  9, hours:208 }, { tOut: 10, hours:182 },
  { tOut: 11, hours:153 }, { tOut: 12, hours:123 }, { tOut: 13, hours: 95 },
  { tOut: 14, hours: 72 }, { tOut: 15, hours: 52 }, { tOut: 16, hours: 37 },
  { tOut: 17, hours: 26 }, { tOut: 18, hours: 18 }, { tOut: 19, hours: 12 },
  { tOut: 20, hours:  9 }, { tOut: 21, hours:  6 }, { tOut: 22, hours:  4 },
];

const T_ANNUAL_AVG_UK  = 9.0;
const T_COLD_FEED      = 10.0;
const RHO_CP           = 0.00116; // kWh/(L·K)

// MIS 3005-D draw-off basis: water delivered at 50 °C. Storing hotter than this
// does not increase delivered energy (more cold is mixed in at the tap) — it
// costs through lower COP and higher standing losses, modelled separately.
export const DHW_DELIVERY_TEMP_C = 50;

// Annual heat to reheat the daily draw-off from the cold feed (no losses,
// no pasteurisation). Shared by the DHW SCOP below and the MCS 031 no-EPC
// (Appendix A) hot water load, so both use the same constants.
export function annualDhwReheatKwh(dailyLitres, storeTemp = DHW_DELIVERY_TEMP_C) {
  if (!(dailyLitres > 0)) return 0;
  return dailyLitres * (storeTemp - T_COLD_FEED) * RHO_CP * 365;
}
export const DHW_COLD_FEED_C = T_COLD_FEED;

// Balance point — outdoor temp at which internal + solar gains meet the fabric
// and ventilation loss. 15.5 °C matches the base of UK degree-day data (and
// MCS 031 Table 1), so demand and load shape use the same assumption about gains.
export const DEFAULT_BALANCE_POINT = 15.5;

// Frosting band — a test point in this outdoor range (EN 14511 A2, EN 14825
// point B) has defrost cycles inside its measured COP.
const FROST_BAND = { min: -3, max: 4 };

export const EMITTER_EXPONENTS = {
  radiator:       { label: 'Radiators (n=1.3)',          n: 1.3  },
  low_temp_panel: { label: 'Low-temp panel (n=1.25)',    n: 1.25 },
  ufh:            { label: 'Underfloor heating (n=1.1)', n: 1.1  },
  fan_coil:       { label: 'Fan coil (n=1.0)',           n: 1.0  },
};

// ---------------------------------------------------------------------------
// CORE HELPERS
// ---------------------------------------------------------------------------

export function carnotCOP(tAir, tFlow) {
  const tHotK  = tFlow + 273.15;
  const tColdK = tAir  + 273.15;
  if (tHotK <= tColdK) return 1;
  return tHotK / (tHotK - tColdK);
}

// Returns:
//   eta            — mean η (display / legacy callers)
//   points         — per-point η
//   etaTable       — [{ tAir, eta }] averaged across flow temps, sorted by tAir
//   defrostInData  — true when a point lies in the frosting band
export function fitEta(testPoints) {
  if (!testPoints || testPoints.length === 0) {
    return { eta: 0, points: [], etaTable: [], defrostInData: false };
  }
  const points = testPoints.map(p => {
    const carnot = carnotCOP(p.tAir, p.tFlow);
    const eta    = carnot > 0 ? p.cop / carnot : 0;
    return { ...p, carnot: +carnot.toFixed(3), eta: +eta.toFixed(4) };
  });
  const eta = points.reduce((s, p) => s + p.eta, 0) / points.length;

  const groups = new Map();
  for (const p of points) {
    if (!groups.has(p.tAir)) groups.set(p.tAir, []);
    groups.get(p.tAir).push(p.eta);
  }
  const etaTable = [...groups.entries()]
    .map(([tAir, etas]) => ({ tAir, eta: etas.reduce((s, e) => s + e, 0) / etas.length }))
    .sort((a, b) => a.tAir - b.tAir);

  const defrostInData = points.some(p => p.tAir >= FROST_BAND.min && p.tAir <= FROST_BAND.max);

  return { eta, points, etaTable, defrostInData };
}

// η at an outdoor temperature: linear between tabulated points, held flat
// beyond the ends. Falls back to a single η when no table is given.
export function etaAt(tAir, etaTable, fallbackEta = 0) {
  if (!etaTable || etaTable.length === 0) return fallbackEta;
  if (tAir <= etaTable[0].tAir) return etaTable[0].eta;
  const last = etaTable[etaTable.length - 1];
  if (tAir >= last.tAir) return last.eta;
  for (let i = 0; i < etaTable.length - 1; i++) {
    const a = etaTable[i], b = etaTable[i + 1];
    if (tAir <= b.tAir) return a.eta + (b.eta - a.eta) * (tAir - a.tAir) / (b.tAir - a.tAir);
  }
  return last.eta;
}

export function estimateCOP(tAir, tFlow, eta) {
  return eta * carnotCOP(tAir, tFlow);
}

function lmtd(tFlow, tReturn, tRoom) {
  const d1 = tFlow  - tRoom;
  const d2 = tReturn - tRoom;
  if (Math.abs(d1 - d2) < 0.01) return d1;
  if (d1 <= 0 || d2 <= 0) return Math.max(d1, d2);
  return (d1 - d2) / Math.log(d1 / d2);
}

export function weatherCompFlowTemp(fraction, tFlowD, tReturnD, tIndoor, n) {
  if (fraction <= 0) return tIndoor + 1;
  const lmtdRated  = lmtd(tFlowD, tReturnD, tIndoor);
  const lmtdTarget = lmtdRated * Math.pow(fraction, 1 / n);
  const deltaT     = tFlowD - tReturnD;
  if (lmtdTarget <= 0) return tIndoor + 1;
  const k = Math.exp(deltaT / lmtdTarget);
  return tIndoor + (deltaT * k) / (k - 1);
}

// Defrost share of heat output when the test data does NOT already include
// defrost. Frosting is worst in humid air just above freezing and eases in
// colder, drier air. Approximate shape: zero above 6 °C, full nominal 0–3 °C,
// tapering to half nominal at -7 °C and below.
function defrostFraction(tOut, nominalPct) {
  const nom = nominalPct / 100;
  if (tOut >= 6)  return 0;
  if (tOut >= 3)  return nom * (6 - tOut) / 3;
  if (tOut >= 0)  return nom;
  if (tOut >= -7) return nom * (1 - 0.5 * (-tOut / 7));
  return nom * 0.5;
}

// ---------------------------------------------------------------------------
// SPACE HEATING SCOP
// ---------------------------------------------------------------------------

export function calculateSpaceHeatingScop({
  eta,
  etaTable,              // from fitEta — preferred over the single η
  defrostInData = false, // from fitEta — suppresses the separate penalty
  heatLossCoefficient,   // W/K
  avgInternalTemp,
  externalTemp,
  designFlowTemp,
  designReturnTemp,
  emitterN,
  defrostPct,
  balancePoint = DEFAULT_BALANCE_POINT,
  degreeDays,            // base 15.5 °C, MCS 031 Table 1 — anchors annual demand
}) {
  const hasTable = Array.isArray(etaTable) && etaTable.length > 0;
  if ((!hasTable && (!eta || eta <= 0)) || !heatLossCoefficient || heatLossCoefficient <= 0) return null;

  const _Ti = isFinite(avgInternalTemp)   ? avgInternalTemp   : 20;
  const _Te = isFinite(externalTemp)       ? externalTemp       : -3;
  const _Tf = isFinite(designFlowTemp)     ? designFlowTemp     : 50;
  const _Tr = isFinite(designReturnTemp)   ? designReturnTemp   : 40;
  const _n  = isFinite(emitterN)           ? emitterN           : 1.3;
  const _dp = defrostInData ? 0 : (isFinite(Number(defrostPct)) ? Number(defrostPct) : 5);
  const _bp = isFinite(balancePoint)       ? balancePoint       : DEFAULT_BALANCE_POINT;

  const designDeltaT = _Ti - _Te;
  if (designDeltaT <= 0) return null;
  const designLoadKw = (heatLossCoefficient * designDeltaT) / 1000;

  const bins = [];
  let binHeat = 0, binElec = 0, binElecNoDefrost = 0;

  for (const bin of UK_BIN_HOURS) {
    if (bin.tOut >= _bp) continue;

    // Net load after gains, as a fraction of the design (no-gains) emitter load
    const fraction = Math.min((_bp - bin.tOut) / designDeltaT, 1);
    if (fraction <= 0) continue;

    const heatKwh = designLoadKw * fraction * bin.hours;
    const tFlow   = weatherCompFlowTemp(fraction, _Tf, _Tr, _Ti, _n);
    const etaBin  = hasTable ? etaAt(bin.tOut, etaTable, eta) : eta;
    const cop     = estimateCOP(bin.tOut, tFlow, etaBin);
    if (!isFinite(cop) || cop <= 0) continue;

    const elecNoDefrost = heatKwh / cop;
    const dFrac         = defrostFraction(bin.tOut, _dp);
    const elecKwh       = (heatKwh * (1 - dFrac)) / cop + heatKwh * dFrac;

    binHeat          += heatKwh;
    binElec          += elecKwh;
    binElecNoDefrost += elecNoDefrost;
    bins.push({ tOut: bin.tOut, hours: bin.hours, fraction, tFlow, eta: etaBin, cop, heatKwh, elecKwh, dFrac });
  }

  if (binElec <= 0) return null;

  // Demand anchor: same formula as MCS 031 Appendix A. Scaling every bin by the
  // same factor leaves SCOP unchanged and makes the totals match MCS 031.
  const anchored = isFinite(degreeDays) && degreeDays > 0;
  const annualHeat = anchored ? (heatLossCoefficient * degreeDays * 24) / 1000 : binHeat;
  const scale = annualHeat / binHeat;

  return {
    scop:          +(binHeat / binElec).toFixed(2),
    scopNoDefrost: +(binHeat / binElecNoDefrost).toFixed(2),
    defrostInData,
    demandBasis:   anchored ? 'degree_days' : 'bins',
    totalHeatKwh:  +annualHeat.toFixed(0),
    totalElecKwh:  +(binElec * scale).toFixed(0),
    binResults: bins.map(b => ({
      tOut:     b.tOut,
      hours:    b.hours,
      fraction: +b.fraction.toFixed(3),
      tFlow:    +b.tFlow.toFixed(1),
      eta:      +b.eta.toFixed(3),
      cop:      +b.cop.toFixed(2),
      heatKwh:  +(b.heatKwh * scale).toFixed(1),
      elecKwh:  +(b.elecKwh * scale).toFixed(1),
      defrost:  +(b.dFrac * 100).toFixed(1),
    })),
  };
}

// ---------------------------------------------------------------------------
// DHW SCOP
// ---------------------------------------------------------------------------

// dailyLitres: from dailyHotWaterDemand() in dhwCalculations.js (MIS 3005-D
// 5.6.2). cylinderLitres: the selected cylinder — no default.
//
// standingLossW: the cylinder's declared standing loss S (W) from its ErP
// label / datasheet, measured at 65 °C store and 20 °C ambient. Scaled
// linearly to the actual store temperature. Omitted → losses not included
// (flagged in the result so the UI can say so).
//
// Reheat COP: the cylinder is treated as mixed and reheated from the
// temperature left after the draw-off to storeTemp; the heat pump flow runs
// coilApproachK above cylinder temperature throughout. COP is integrated over
// that rise. coilApproachK is the main sensitivity — 5 K is a generous coil,
// 10 K a tight one.
export function calculateDHWScop({
  eta,
  etaTable,
  dailyLitres,
  cylinderLitres,
  storeTemp        = 55,
  annualAvgTemp    = T_ANNUAL_AVG_UK,
  coilApproachK    = 8,
  reheatsPerDay    = 2,          // reheats are usually top-ups, not full cold reheats
  minFlowTemp      = 35,          // lowest tested flow temp — η is not extrapolated below it
  standingLossW    = null,
  pasteurisation   = 'heat_pump', // 'heat_pump' | 'immersion' | 'none'
}) {
  const hasTable = Array.isArray(etaTable) && etaTable.length > 0;
  if (!hasTable && (!eta || eta <= 0)) return null;
  if (!dailyLitres || dailyLitres <= 0) return null;
  if (!cylinderLitres || cylinderLitres <= 0) return null;

  const etaDhw = hasTable ? etaAt(annualAvgTemp, etaTable, eta) : eta;

  // Delivered energy — MIS 3005-D basis, independent of store temperature
  const drawKwh = annualDhwReheatKwh(dailyLitres, DHW_DELIVERY_TEMP_C);

  // Standing losses
  const lossesIncluded = isFinite(standingLossW) && standingLossW > 0;
  const lossKwh = lossesIncluded
    ? standingLossW * Math.max(storeTemp - 20, 0) / (65 - 20) * 8760 / 1000
    : 0;

  // Reheat: integrate 1/COP over the cylinder temperature rise
  const reheatKwh       = drawKwh + lossKwh;
  const perReheatKwh    = reheatKwh / 365 / Math.max(reheatsPerDay, 1);
  const cylinderCapKwh  = cylinderLitres * RHO_CP;
  const tStart          = Math.max(storeTemp - perReheatKwh / cylinderCapKwh, T_COLD_FEED);
  const steps           = 50;
  let invCopSum = 0;
  for (let i = 0; i < steps; i++) {
    const tCyl  = tStart + (storeTemp - tStart) * (i + 0.5) / steps;
    // Carnot-η extrapolated to very low lift gives unrealistic COPs (8+), so
    // the flow temperature is held at the lowest tested flow temp while the
    // cylinder is cold.
    const tFlow = Math.max(tCyl + coilApproachK, minFlowTemp);
    invCopSum  += 1 / estimateCOP(annualAvgTemp, tFlow, etaDhw);
  }
  const copReheat  = steps / invCopSum;
  const elecReheat = reheatKwh / copReheat;

  // Pasteurisation: whole cylinder storeTemp → 60 °C weekly
  const deltaPast = 60 - storeTemp;
  const pastKwh   = pasteurisation !== 'none' && deltaPast > 0
    ? cylinderLitres * deltaPast * RHO_CP * 52 : 0;
  // Heat pump COP at a 65 °C flow is extrapolated beyond typical test data
  const copPast   = pasteurisation === 'immersion' ? 1 : estimateCOP(annualAvgTemp, 60 + coilApproachK, etaDhw);
  const elecPast  = pastKwh > 0 ? pastKwh / copPast : 0;

  const totalDHWHeatKwh = drawKwh + lossKwh + pastKwh;
  const totalElecKwh    = elecReheat + elecPast;
  if (totalElecKwh <= 0) return null;

  return {
    dhwScop:         +(totalDHWHeatKwh / totalElecKwh).toFixed(2),
    dailyLitres,
    cylinderLitres,
    drawKwh:         +drawKwh.toFixed(0),
    lossKwh:         +lossKwh.toFixed(0),
    lossesIncluded,
    pastKwh:         +pastKwh.toFixed(0),
    // kept for existing callers: draw + losses, i.e. what the reheats supply
    annualReheatKwh: +reheatKwh.toFixed(0),
    totalDHWHeatKwh: +totalDHWHeatKwh.toFixed(0),
    totalElecKwh:    +totalElecKwh.toFixed(0),
    elecReheatKwh:   +elecReheat.toFixed(0),
    elecPastKwh:     +elecPast.toFixed(0),
    copReheat:       +copReheat.toFixed(2),
    copPast:         +copPast.toFixed(2),
    reheatStartC:    +tStart.toFixed(1),
  };
}

// ---------------------------------------------------------------------------
// WHOLE-SYSTEM SCOP
// ---------------------------------------------------------------------------

export function calculateWholeSystemScop(shResult, dhwResult) {
  if (!shResult) return null;
  const totalHeat = shResult.totalHeatKwh + (dhwResult?.totalDHWHeatKwh ?? 0);
  const totalElec = shResult.totalElecKwh + (dhwResult?.totalElecKwh    ?? 0);
  if (totalElec <= 0) return null;
  return {
    wholeSystemScop: +(totalHeat / totalElec).toFixed(2),
    totalHeatKwh:    +totalHeat.toFixed(0),
    totalElecKwh:    +totalElec.toFixed(0),
  };
}

// ---------------------------------------------------------------------------
// SHARED ENTRY POINT — used by Summary.jsx and buildHeatLossPayload.js
// ---------------------------------------------------------------------------

// Cleans raw UI test points (strings, blanks) into numbers.
export function parseTestPoints(testPoints) {
  return (testPoints || [])
    .filter(p => p.cop !== '' && parseFloat(p.cop) > 0)
    .map(p => ({ tAir: parseFloat(p.tAir), tFlow: parseFloat(p.tFlow), cop: parseFloat(p.cop) }));
}

// One call that produces every performance figure the screen and PDF show.
// Degree days come from the same MCS 031 postcode table the MCS 031 estimate
// uses, so both agree on space-heating demand.
export function estimatePerformance({
  testPoints,
  emitterType,
  defrostPct,
  heatLossCoefficient,
  avgInternalTemp,
  externalTemp,
  designFlowTemp,
  designReturnTemp,
  postcode,
  bedrooms,
  occupants,
  cylinderLitres,
  storeTemp = 55,
}) {
  const validTestPoints = parseTestPoints(testPoints);
  const fit = validTestPoints.length >= 2
    ? fitEta(validTestPoints)
    : { eta: 0, points: [], etaTable: [], defrostInData: false };
  const emitterN   = EMITTER_EXPONENTS[emitterType]?.n ?? 1.3;
  const degreeDays = getMCSDataFromPostcode(postcode)?.degreeDays ?? null;

  const sh = fit.eta > 0 && heatLossCoefficient > 0
    ? calculateSpaceHeatingScop({
        eta:           fit.eta,
        etaTable:      fit.etaTable,
        defrostInData: fit.defrostInData,
        heatLossCoefficient,
        avgInternalTemp,
        externalTemp,
        designFlowTemp,
        designReturnTemp,
        emitterN,
        defrostPct,
        balancePoint:  DEFAULT_BALANCE_POINT,
        degreeDays,
      })
    : null;

  const dhwDemand = dailyHotWaterDemand({ bedrooms, occupants });
  const dhw = fit.eta > 0 && dhwDemand
    ? calculateDHWScop({
        eta:            fit.eta,
        etaTable:       fit.etaTable,
        dailyLitres:    dhwDemand.litres,
        cylinderLitres: cylinderLitres || 0,
        storeTemp,
        minFlowTemp:    Math.min(...validTestPoints.map(p => p.tFlow)),
      })
    : null;

  return {
    validTestPoints,
    fit,
    emitterN,
    degreeDays,
    dhwDemand,
    sh,
    dhw,
    whole: calculateWholeSystemScop(sh, dhw),
  };
}
