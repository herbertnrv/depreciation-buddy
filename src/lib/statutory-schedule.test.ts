import { it, expect } from 'vitest';
import { computeYearSchedule, type AssetInput } from './depreciation';
import { statutoryRows, sumRows, classify, balanceSheet } from './statutory-schedule';
const base: AssetInput = { id: 'a', asset_number: 'A-1', category: 'Kitchen equipment', description: 'Oven', purchase_date: '2024-01-10', purchase_price: 120000000, rate_per_year: .2, disposal_date: null, location: 'Kitchen' };
it('rolls cost and accumulated depreciation forward with the stated formulas', () => {
  const s = computeYearSchedule({ ...base, impairments: [{ date: '2026-03-01', amount: 6000000, reason: 'Damage' }] }, 2026);
  const [r] = statutoryRows([s]);
  expect(r.costClose).toBe(r.costOpen + r.costAdd - r.costDisp + r.costTransfer);
  expect(r.accClose).toBeCloseTo(r.accOpen + r.depr + r.impairment - r.reversal - r.accDisp + r.accTransfer);
  expect(r.nbvClose).toBeCloseTo(s.closingNBV); expect(r.nbvPrior).toBeCloseTo(s.openingNBV); expect(r.impairment).toBe(6000000);
});
it('keeps fully depreciated assets with cost and accumulated depreciation and marks them', () => {
  const [r] = statutoryRows([computeYearSchedule({ ...base, purchase_date: '2015-01-01' }, 2026)]);
  expect(r.costClose).toBe(120000000); expect(r.accClose).toBeCloseTo(120000000); expect(r.fullyDepreciated).toBe(true);
});
it('disposal removes cost and accumulated depreciation to zero', () => {
  const [r] = statutoryRows([computeYearSchedule({ ...base, disposals_history: [{ date: '2026-07-15', fraction: 1, type: 'Sale', proceeds: 0, costs: 0 }] }, 2026)]);
  expect(r.costDisp).toBe(120000000); expect(r.costClose).toBe(0); expect(r.accClose).toBeCloseTo(0);
});
it('separates PPE, intangible assets and assets under construction', () => {
  expect(classify('Kitchen equipment')).toBe('ppe'); expect(classify('Software licences')).toBe('intangible'); expect(classify('Building', true)).toBe('construction');
});
it('class transfer nets to zero in total and balance sheet equals totals', () => {
  const s = computeYearSchedule({ ...base, transfers: [{ date: '2026-05-01', category: 'Software', cost_centre: 'Hotel' }] }, 2026);
  const rows = statutoryRows([s]); expect(rows).toHaveLength(2);
  const t = sumRows(rows); expect(t.costTransfer).toBe(0); expect(t.accTransfer).toBeCloseTo(0); expect(t.nbvClose).toBeCloseTo(s.closingNBV);
  const bs = balanceSheet(rows); expect(bs.reduce((x, b) => x + b.nbv, 0)).toBeCloseTo(s.closingNBV); expect(bs.reduce((x, b) => x + b.priorNbv, 0)).toBeCloseTo(s.openingNBV);
});
import { filterSchedules } from './statutory-schedule';
it('filters by text, group, date range, cost centre, price and status', () => {
  const list = [computeYearSchedule({ ...base, supplier: 'Bosch', cost_centre: 'Restaurant' }, 2026), computeYearSchedule({ ...base, id: 'b', asset_number: 'S-9', category: 'Software', description: 'PMS', purchase_date: '2025-06-01', purchase_price: 30000000, invoice_number: 'RE-77' }, 2026), computeYearSchedule({ ...base, id: 'c', purchase_date: '2015-01-01', purchase_price: 5000000 }, 2026)];
  expect(filterSchedules(list, { text: 'bosch' }).map(s => s.asset.id)).toEqual(['a']);
  expect(filterSchedules(list, { text: 're-77' }).map(s => s.asset.id)).toEqual(['b']);
  expect(filterSchedules(list, { cls: 'intangible' }).map(s => s.asset.id)).toEqual(['b']);
  expect(filterSchedules(list, { from: '2024-01-01', to: '2024-12-31' }).map(s => s.asset.id)).toEqual(['a']);
  expect(filterSchedules(list, { costCentre: 'Restaurant' }).map(s => s.asset.id)).toEqual(['a']);
  expect(filterSchedules(list, { minPrice: 10000000, maxPrice: 50000000 }).map(s => s.asset.id)).toEqual(['b']);
  expect(filterSchedules(list, { status: 'fully' }).map(s => s.asset.id)).toEqual(['c']);
  expect(sumRows(statutoryRows(filterSchedules(list, { status: 'fully' }))).costClose).toBe(5000000);
});
import { statutoryTable, title, label } from './statutory-export';
it('report table has no month columns; summary mode has only group totals and total', () => {
  const rows = statutoryRows([computeYearSchedule(base, 2026), computeYearSchedule({ ...base, id: 'b', category: 'Software' }, 2026)]);
  const sum = statutoryTable({ rows, mode: 'summary', dir: 'asc', lang: 'EN' });
  expect(sum.lead.length + sum.amountHead.length).toBe(15); expect(sum.amountHead).not.toContain('Jan');
  expect(sum.body.map(r => r.kind)).toEqual(['subtotal', 'subtotal', 'total']);
  expect(statutoryTable({ rows, mode: 'grouped', dir: 'asc', lang: 'EN' }).body.filter(r => r.kind === 'asset')).toHaveLength(2);
  expect(title(2026, 'DEEN')).toBe('Anlagespiegel zum 31.12.2026 / Fixed Asset Schedule');
  expect(label('Book value', 'DEEN')).toBe('Buchwert / Book value');
});
import { statutoryChecks, proposeNumbers } from './statutory-schedule';
it('controls pass for consistent data incl. impairment and catch differences', () => {
  const a = { ...base, impairments: [{ date: '2026-03-01', amount: 6000000, reason: 'x' }] };
  const now = [computeYearSchedule(a, 2026)], prior = [computeYearSchedule(a, 2025)];
  const t = sumRows(statutoryRows(now)); const views = [t, t, t];
  expect(statutoryChecks(now, prior, views)).toEqual([]);
  expect(statutoryChecks(now, [], views).map(i => i.check)).toEqual(['opening']);
  expect(statutoryChecks(now, prior, [t, { ...t, nbvClose: t.nbvClose + 1000 }, t]).map(i => i.check)).toEqual(['views']);
  const broken = [{ ...now[0], closingAccumulated: now[0].closingAccumulated + now[0].impairment }];
  expect(statutoryChecks(broken, prior, views).some(i => i.check === 'formula')).toBe(true);
});
it('proposes unique numbers only for assets without number', () => {
  const p = proposeNumbers([{ id: '1', asset_number: 'KIT-0001', category: 'Kitchen', description: 'a', purchase_date: '2020-01-01' }, { id: '2', asset_number: null, category: 'Kitchen', description: 'b', purchase_date: '2021-01-01' }, { id: '3', asset_number: ' ', category: 'Kitchen', description: 'c', purchase_date: '2022-01-01' }]);
  expect(p.map(x => [x.id, x.number])).toEqual([['2', 'KIT-0002'], ['3', 'KIT-0003']]);
});
it('numbers oldest first, natural description, then location, per prefix, incl. disposed', () => {
  const r = (id: string, d: string, desc: string, loc: string, cat = 'Kitchen', num: string | null = null) => ({ id, asset_number: num, category: cat, description: desc, purchase_date: d, location: loc, disposal_date: '2024-01-01' });
  const p = proposeNumbers([r('a', '2020-05-01', 'fridge 10', 'A'), r('b', '2020-05-01', 'fridge 2', 'B'), r('c', '2019-01-01', 'oven', 'A'), r('d', '2020-05-01', 'fridge 2', 'A'), r('e', '2018-01-01', 'bed', 'R', 'Hotel'), r('x', '2010-01-01', 'old', 'A', 'Kitchen', 'kit-0002')]);
  expect(p.map(x => [x.id, x.number])).toEqual([['e', 'HOT-0001'], ['c', 'KIT-0001'], ['d', 'KIT-0003'], ['b', 'KIT-0004'], ['a', 'KIT-0005']]);
});
