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
export type CheckIssue = { check: 'formula' | 'opening' | 'views'; scope: string; diff: number };
const off = (a: number, b: number) => Math.abs(a - b) > 0.5;
/** Controls for the statutory schedule; tolerance of 0.5 currency units for display rounding. */
export function statutoryChecks(schedules: YearSchedule[], prior: YearSchedule[], viewTotals: Record<string, number>[], tolerance = 0.5): CheckIssue[] {
  const issues: CheckIssue[] = [], rows = statutoryRows(schedules);
  const label = (s: YearSchedule) => `${s.asset.asset_number || ''} ${s.asset.description}`.trim();
  const byId = new Map<string, StatRow[]>(); for (const r of rows) byId.set(r.id, [...(byId.get(r.id) || []), r]);
  const test = (scope: string, own: Record<AmountKey, number>, eng: { cost: number; acc: number; nbv: number }) => {
    for (const [d] of [[own.costOpen + own.costAdd - own.costDisp + own.costTransfer - own.costClose], [own.accOpen + own.depr + own.impairment - own.reversal - own.accDisp + own.accTransfer - own.accClose], [own.costClose - own.accClose - own.nbvClose], [own.costClose - eng.cost], [own.accClose - eng.acc], [own.nbvClose - eng.nbv]]) if (Math.abs(d) > tolerance) { issues.push({ check: 'formula', scope, diff: d }); break; } };
  for (const s of schedules) test(label(s), sumRows(byId.get(s.asset.id) || []), { cost: s.closingCost, acc: s.closingAccumulated, nbv: s.closingNBV });
  for (const cls of CLASS_ORDER) { const ids = new Set(rows.filter(r => r.cls === cls).map(r => r.id)); if (!ids.size) continue; const g = rows.filter(r => r.cls === cls), t = sumRows(g);
    for (const d of [t.costClose - t.costOpen - t.costAdd + t.costDisp - t.costTransfer, t.accClose - t.accOpen - t.depr - t.impairment + t.reversal + t.accDisp - t.accTransfer, t.costClose - t.accClose - t.nbvClose]) if (Math.abs(d) > tolerance) { issues.push({ check: 'formula', scope: CLASS_LABEL[cls], diff: d }); break; } }
  const all = schedules.reduce((a, s) => ({ cost: a.cost + s.closingCost, acc: a.acc + s.closingAccumulated, nbv: a.nbv + s.closingNBV }), { cost: 0, acc: 0, nbv: 0 });
  test('TOTAL', sumRows(rows), all);
  const p = new Map(prior.map(s => [s.asset.id, s]));
  for (const s of schedules) { const q = p.get(s.asset.id), oc = q?.closingCost ?? 0, oa = q?.closingAccumulated ?? 0;
    if (Math.abs(s.openingCost - oc) > tolerance || Math.abs(s.openingAccumulated - oa) > tolerance) issues.push({ check: 'opening', scope: label(s), diff: (s.openingCost - s.openingAccumulated) - (oc - oa) }); }
  const monthly = { nbvClose: all.nbv, depr: schedules.reduce((t, s) => t + s.yearDepreciation, 0), display: schedules.reduce((t, s) => t + s.displayMonths.reduce((x, y) => x + y, 0), 0) };
  viewTotals.forEach((v, i) => { const d = Math.max(Math.abs(v.nbvClose - monthly.nbvClose), Math.abs(v.depr - monthly.depr), Math.abs(Math.round(v.depr) - monthly.display) > 1 ? Math.abs(Math.round(v.depr) - monthly.display) : 0); if (d > tolerance) issues.push({ check: 'views', scope: ['Totals per group', 'Assets per group', 'All assets'][i] || String(i), diff: d }); });
  void off; return issues;
}
/** Same prefix as the asset form's Auto-number button. */
export function numberPrefix(category: string) { return category.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'AST'; }
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** Proposes PREFIX-0001 numbers for assets without one: oldest purchase first, then description (natural), then location; existing numbers are never reused. */
export function proposeNumbers(assets: { id: string; asset_number: string | null; category: string; description: string; purchase_date: string; location?: string | null }[]) {
  const used = new Set(assets.map(a => (a.asset_number || '').trim().toLowerCase()).filter(Boolean));
  return assets.filter(a => !(a.asset_number || '').trim())
    .sort((a, b) => (a.purchase_date || '').localeCompare(b.purchase_date || '') || natural.compare(a.description || '', b.description || '') || natural.compare(a.location || '', b.location || ''))
    .map(a => {
      const prefix = numberPrefix(a.category); let n = 1; while (used.has(`${prefix}-${String(n).padStart(4, '0')}`.toLowerCase())) n++;
      const number = `${prefix}-${String(n).padStart(4, '0')}`; used.add(number.toLowerCase());
      return { id: a.id, category: a.category, description: a.description, location: a.location || '', purchase_date: a.purchase_date, number };
    });
}
