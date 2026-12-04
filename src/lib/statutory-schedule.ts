import type { YearSchedule } from './depreciation';
export type AssetClass = 'ppe' | 'intangible' | 'construction';
export const CLASS_ORDER: AssetClass[] = ['ppe', 'intangible', 'construction'];
export const CLASS_LABEL: Record<AssetClass, string> = { ppe: 'Property, plant and equipment (IAS 16)', intangible: 'Intangible assets (IAS 38)', construction: 'Assets under construction' };
const INTANGIBLE = /software|licen[cs]e|lizenz|intangible|immateriell|patent|trademark|marke|website|goodwill|franchise|konzession|concession/i;
export function classify(category: string, underConstruction?: boolean): AssetClass {
  if (underConstruction) return 'construction';
  return INTANGIBLE.test(category) ? 'intangible' : 'ppe';
}
export type StatRow = { id: string; cls: AssetClass; assetNumber: string; description: string; location: string; date: string; category: string;
  costOpen: number; costAdd: number; costDisp: number; costTransfer: number; costClose: number;
  accOpen: number; depr: number; impairment: number; reversal: number; accDisp: number; accTransfer: number; accClose: number;
  nbvClose: number; nbvPrior: number; fullyDepreciated: boolean; method: string; lifeMonths: number; rate: number };
export const AMOUNT_KEYS = ['costOpen','costAdd','costDisp','costTransfer','costClose','accOpen','depr','impairment','reversal','accDisp','accTransfer','accClose','nbvClose','nbvPrior'] as const;
export type AmountKey = typeof AMOUNT_KEYS[number];
function base(s: YearSchedule, cls: AssetClass): StatRow {
  const a = s.asset, imp = s.impairmentMovements || [];
  return { id: a.id, cls, assetNumber: a.asset_number || '', description: a.description, location: a.location || '', date: a.in_service_date || a.purchase_date, category: s.category,
    costOpen: 0, costAdd: 0, costDisp: 0, costTransfer: 0, costClose: 0, accOpen: 0, depr: 0,
    impairment: imp.filter(m => m.amount > 0).reduce((t, m) => t + m.amount, 0), reversal: -imp.filter(m => m.amount < 0).reduce((t, m) => t + m.amount, 0),
    accDisp: 0, accTransfer: 0, accClose: 0, nbvClose: 0, nbvPrior: 0, fullyDepreciated: s.status === 'Fully depreciated',
    method: a.method || 'straight-line', lifeMonths: s.usefulLifeMonths, rate: a.rate_per_year };
}
function finish(r: StatRow): StatRow {
  r.costClose = r.costOpen + r.costAdd - r.costDisp + r.costTransfer;
  r.accClose = r.accOpen + r.depr + r.impairment - r.reversal - r.accDisp + r.accTransfer;
  r.nbvClose = r.costClose - r.accClose; return r;
}
/** Builds statutory rollforward rows from unchanged schedule results; a class change during the year splits into a transfer-out and a transfer-in row. */
export function statutoryRows(schedules: YearSchedule[]): StatRow[] {
  const rows: StatRow[] = [];
  for (const s of schedules) {
    const closeCls = classify(s.category, s.asset.under_construction);
    const openCategory = s.transferMovements?.[0]?.from ?? s.category;
    const openCls = classify(openCategory, s.asset.under_construction);
    const main = base(s, closeCls);
    Object.assign(main, { costAdd: s.additions, costDisp: s.costRemoved, depr: s.yearDepreciation, accDisp: s.disposalAccumulatedRemoved, nbvPrior: s.openingNBV });
    if (openCls === closeCls) { main.costOpen = s.openingCost; main.accOpen = s.openingAccumulated; }
    else {
      const out = base(s, openCls); out.impairment = 0; out.reversal = 0; out.fullyDepreciated = false; out.category = openCategory;
      Object.assign(out, { costOpen: s.openingCost, accOpen: s.openingAccumulated, costTransfer: -s.openingCost, accTransfer: -s.openingAccumulated, nbvPrior: s.openingNBV });
      main.costTransfer = s.openingCost; main.accTransfer = s.openingAccumulated; main.nbvPrior = 0;
      rows.push(finish(out));
    }
    rows.push(finish(main));
  }
  return rows;
}
export function sumRows(rows: StatRow[]) { const t = Object.fromEntries(AMOUNT_KEYS.map(k => [k, 0])) as Record<AmountKey, number>; for (const r of rows) for (const k of AMOUNT_KEYS) t[k] += r[k]; return t; }
export function groupPolicy(rows: StatRow[]) {
  const methods = [...new Set(rows.map(r => r.method))];
  const lives = rows.map(r => r.lifeMonths).filter(n => n > 0);
  const years = (m: number) => Math.round(m / 12 * 10) / 10;
  const life = lives.length ? (Math.min(...lives) === Math.max(...lives) ? `${years(lives[0])}` : `${years(Math.min(...lives))}–${years(Math.max(...lives))}`) : '';
  const rates = lives.map(l => 1200 / l);
  const rate = rates.length ? (Math.min(...rates) === Math.max(...rates) ? `${rates[0].toFixed(1)} %` : `${Math.min(...rates).toFixed(1)}–${Math.max(...rates).toFixed(1)} %`) : '';
  return { model: 'Cost model', methods, life, rate };
}
/** Balance-sheet presentation for the year and prior year (prior = opening balances). */
export function balanceSheet(rows: StatRow[]) {
  return CLASS_ORDER.map(cls => { const t = sumRows(rows.filter(r => r.cls === cls));
    return { cls, cost: t.costClose, acc: t.accClose, nbv: t.nbvClose, priorCost: t.costOpen, priorAcc: t.accOpen, priorNbv: t.costOpen - t.accOpen }; });
}
export type StatFilter = { text?: string; cls?: AssetClass | ''; from?: string; to?: string; costCentre?: string; minPrice?: number; maxPrice?: number; status?: 'active' | 'fully' | 'disposed' | '' };
export function statusKey(s: YearSchedule): 'active' | 'fully' | 'disposed' { return s.status === 'Disposed' ? 'disposed' : s.status === 'Fully depreciated' ? 'fully' : 'active'; }
/** Filters schedules for the statutory view; totals are built from the returned subset. */
export function filterSchedules(list: YearSchedule[], f: StatFilter): YearSchedule[] {
  const q = (f.text || '').trim().toLowerCase();
  return list.filter(s => { const a = s.asset, date = a.in_service_date || a.purchase_date, price = (a.purchase_price + (a.additional_costs || 0)) * (a.exchange_rate ?? 1);
    if (q && ![a.asset_number, a.description, a.location, a.supplier, a.invoice_number].some(v => (v || '').toLowerCase().includes(q))) return false;
    if (f.cls && classify(s.category, a.under_construction) !== f.cls) return false;
    if (f.from && date < f.from) return false; if (f.to && date > f.to) return false;
    if (f.costCentre && s.costCentre !== f.costCentre) return false;
    if (f.minPrice != null && price < f.minPrice) return false; if (f.maxPrice != null && price > f.maxPrice) return false;
    if (f.status && statusKey(s) !== f.status) return false;
    return true; });
}
