import { Fragment, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { FileSpreadsheet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { money, dateLabel } from '@/lib/asset-model';
import { useSettings } from '@/lib/settings-context';
import { useT } from '@/lib/i18n';
import type { YearSchedule } from '@/lib/depreciation';
import { statutoryRows, sumRows, groupPolicy, balanceSheet, CLASS_ORDER, CLASS_LABEL, AMOUNT_KEYS, type StatRow, type AmountKey } from '@/lib/statutory-schedule';

const HEAD: { key: AmountKey; label: string }[] = [
  { key: 'costOpen', label: '01.01.' }, { key: 'costAdd', label: 'Additions' }, { key: 'costDisp', label: 'Disposals' }, { key: 'costTransfer', label: 'Transfers' }, { key: 'costClose', label: '31.12.' },
  { key: 'accOpen', label: '01.01.' }, { key: 'depr', label: 'Depreciation for the year' }, { key: 'impairment', label: 'Impairment' }, { key: 'reversal', label: 'Reversal' }, { key: 'accDisp', label: 'Disposals' }, { key: 'accTransfer', label: 'Transfers' }, { key: 'accClose', label: '31.12.' },
  { key: 'nbvClose', label: '31.12.' }, { key: 'nbvPrior', label: '31.12. prior year' },
];

export function StatutorySchedule({ schedules, year }: { schedules: YearSchedule[]; year: number }) {
  const { settings } = useSettings(), t = useT(), cur = settings.reportingCurrency;
  const rows = useMemo(() => statutoryRows(schedules), [schedules]);
  const classes = CLASS_ORDER.map(cls => ({ cls, rows: rows.filter(r => r.cls === cls).sort((a, b) => a.category.localeCompare(b.category) || a.assetNumber.localeCompare(b.assetNumber, undefined, { numeric: true })) })).filter(g => g.rows.length);
  const total = sumRows(rows), bs = balanceSheet(rows);
  const f = (n: number) => money(n, cur);
  const num = (n: number) => <td className={`p-2 text-right font-mono whitespace-nowrap ${n < 0 ? 'text-destructive' : ''}`}>{f(n)}</td>;
  const method = (m: string) => t(m === 'none' ? 'No depreciation' : m === 'declining-balance' ? 'Declining balance' : 'Straight-line');

  const exportExcel = () => {
    const aoa: (string | number)[][] = [[settings.companyName], [`${t('Statutory asset schedule')} ${year} · ${cur}`], [],
      [t('Inv #'), t('Description'), t('Location'), t('Acquisition date'), ...HEAD.map((h, i) => `${i < 5 ? t('Cost') : i < 12 ? t('Acc. depr. & impairment') : t('Book value')} ${t(h.label)}`), t('Status')]];
    for (const g of classes) {
      aoa.push([t(CLASS_LABEL[g.cls])]);
      for (const r of g.rows) aoa.push([r.assetNumber, r.description, r.location, dateLabel(r.date), ...AMOUNT_KEYS.map(k => Math.round(r[k])), r.fullyDepreciated ? t('Fully depreciated') : '']);
      const s = sumRows(g.rows); aoa.push(['', `${t('Subtotal')} ${t(CLASS_LABEL[g.cls])}`, '', '', ...AMOUNT_KEYS.map(k => Math.round(s[k]))]);
    }
    aoa.push(['', t('TOTAL'), '', '', ...AMOUNT_KEYS.map(k => Math.round(total[k]))], [], [t('Balance sheet presentation'), '', '', '', year, year - 1]);
    for (const b of bs.filter(b => b.cost || b.priorCost)) aoa.push([t(CLASS_LABEL[b.cls])], ['', t('Cost'), '', '', b.cost, b.priorCost], ['', t('Less accumulated depreciation and impairment'), '', '', -b.acc, -b.priorAcc], ['', t('Book value'), '', '', b.nbv, b.priorNbv]);
    const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = [{ wch: 12 }, { wch: 36 }, { wch: 16 }, { wch: 12 }, ...AMOUNT_KEYS.map(() => ({ wch: 15 }))];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Asset schedule'); XLSX.writeFile(wb, `statutory-asset-schedule-${year}.xlsx`);
  };

  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">{t('Notes to the financial statements — based on IAS 16 and IAS 38')} · {cur}</p>
      <Button variant="outline" size="sm" onClick={exportExcel} disabled={!rows.length}><FileSpreadsheet className="h-4 w-4 mr-2" />Excel</Button>
    </div>
    <div className="rounded-lg border border-border bg-card overflow-auto max-h-[calc(100vh-240px)]">
      <table className="w-full text-xs">
        <thead className="bg-muted sticky top-0 z-10">
          <tr><th colSpan={4} className="p-2 text-left sticky left-0 bg-muted"></th><th colSpan={5} className="p-2 border-l border-border">{t('Acquisition cost')}</th><th colSpan={7} className="p-2 border-l border-border">{t('Accumulated depreciation and impairment')}</th><th colSpan={2} className="p-2 border-l border-border">{t('Book value')}</th></tr>
          <tr>{['Inv #', 'Description', 'Location', 'Acquisition date'].map(h => <th key={h} className={`p-2 text-left whitespace-nowrap ${h === 'Description' ? 'sticky left-0 bg-muted' : ''}`}>{t(h)}</th>)}{HEAD.map((h, i) => <th key={h.key} className={`p-2 text-right whitespace-nowrap ${[0, 5, 12].includes(i) ? 'border-l border-border' : ''}`}>{t(h.label)}</th>)}</tr>
        </thead>
        <tbody>
          {classes.map(g => { const s = sumRows(g.rows), p = groupPolicy(g.rows); return <Fragment key={g.cls}>
            <tr className="bg-secondary/60"><td colSpan={18} className="p-2 font-semibold">{t(CLASS_LABEL[g.cls])}<span className="ml-3 font-normal text-muted-foreground">{t('Measurement model')}: {t(p.model)} · {t('Depreciation method')}: {g.cls==='construction'?t('No depreciation'):p.methods.map(method).join(', ')} · {t('Useful life (years)')}: {g.cls==='construction'?'–':p.life || '–'} · {t('Rate')}: {g.cls==='construction'?'–':p.rate || '–'}</span></td></tr>
            {g.rows.map((r: StatRow, i) => <tr key={`${r.id}-${i}`} className="border-t border-border">
              <td className="p-2 whitespace-nowrap">{r.assetNumber || '–'}</td>
              <td className="p-2 sticky left-0 bg-card min-w-[180px]">{r.description}{r.fullyDepreciated && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{t('fully depreciated')}</span>}</td>
              <td className="p-2">{r.location || '–'}</td><td className="p-2 whitespace-nowrap">{dateLabel(r.date)}</td>
              {AMOUNT_KEYS.map(k => <Fragment key={k}>{num(r[k])}</Fragment>)}
            </tr>)}
            <tr className="border-t border-border font-semibold bg-muted/40"><td colSpan={4} className="p-2">{t('Subtotal')} {t(CLASS_LABEL[g.cls])}</td>{AMOUNT_KEYS.map(k => <Fragment key={k}>{num(s[k])}</Fragment>)}</tr>
          </Fragment>; })}
          <tr className="border-t-2 border-foreground font-bold"><td colSpan={4} className="p-2">{t('TOTAL')}</td>{AMOUNT_KEYS.map(k => <Fragment key={k}>{num(total[k])}</Fragment>)}</tr>
        </tbody>
      </table>
    </div>
    <section className="rounded-lg border border-border bg-card p-4 max-w-3xl">
      <h3 className="font-semibold mb-3">{t('Balance sheet presentation')}</h3>
      <table className="w-full text-sm"><thead><tr><th></th><th className="text-right p-1">31.12.{year}</th><th className="text-right p-1">31.12.{year - 1}</th></tr></thead>
        <tbody>{bs.filter(b => b.cost || b.priorCost).map(b => <Fragment key={b.cls}>
          <tr><td colSpan={3} className="pt-3 font-semibold">{t(CLASS_LABEL[b.cls])}</td></tr>
          <tr><td className="p-1">{t('Cost')}</td>{num(b.cost)}{num(b.priorCost)}</tr>
          <tr><td className="p-1">{t('Less accumulated depreciation and impairment')}</td>{num(-b.acc)}{num(-b.priorAcc)}</tr>
          <tr className="border-t border-border font-semibold"><td className="p-1">{t('Book value')}</td>{num(b.nbv)}{num(b.priorNbv)}</tr>
        </Fragment>)}
          <tr className="border-t-2 border-foreground font-bold"><td className="p-1">{t('TOTAL')} {t('Book value')}</td>{num(total.nbvClose)}{num(total.costOpen - total.accOpen)}</tr>
        </tbody></table>
    </section>
  </div>;
}
