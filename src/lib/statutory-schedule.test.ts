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
