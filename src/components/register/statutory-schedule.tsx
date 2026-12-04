import { Fragment, useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FileText, Printer, FileSpreadsheet, ChevronDown, ChevronRight, ArrowUp, ArrowDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { schedulesForYear } from '@/lib/local-db';
import { statutoryChecks } from '@/lib/statutory-schedule';
import { statutoryTable } from '@/lib/statutory-export';
import { downloadStatutoryPDF, printStatutory, downloadStatutoryExcel, type ReportLang, type ReportMode } from '@/lib/statutory-export';
import { money, dateLabel } from '@/lib/asset-model';
import { useSettings } from '@/lib/settings-context';
import { useT } from '@/lib/i18n';
import type { YearSchedule } from '@/lib/depreciation';
import { statutoryRows, sumRows, groupPolicy, balanceSheet, CLASS_ORDER, CLASS_LABEL, AMOUNT_KEYS, type StatRow, type AmountKey, type StatFilter, type AssetClass, filterSchedules } from '@/lib/statutory-schedule';

const HEAD: { key: AmountKey; label: string }[] = [
  { key: 'costOpen', label: '01.01.' }, { key: 'costAdd', label: 'Additions' }, { key: 'costDisp', label: 'Disposals' }, { key: 'costTransfer', label: 'Transfers' }, { key: 'costClose', label: '31.12.' },
  { key: 'accOpen', label: '01.01.' }, { key: 'depr', label: 'Depreciation for the year' }, { key: 'impairment', label: 'Impairment' }, { key: 'reversal', label: 'Reversal' }, { key: 'accDisp', label: 'Disposals' }, { key: 'accTransfer', label: 'Transfers' }, { key: 'accClose', label: '31.12.' },
  { key: 'nbvClose', label: '31.12.' }, { key: 'nbvPrior', label: '31.12. prior year' },
];

export function StatutorySchedule({ schedules, year }: { schedules: YearSchedule[]; year: number }) {
  const { settings } = useSettings(), t = useT(), cur = settings.reportingCurrency;
  const [mode, setMode] = useState<'summary' | 'grouped' | 'flat'>('summary');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [collapsed, setCollapsed] = useState<Set<AssetClass>>(new Set());
  const [filter, setFilter] = useState<StatFilter>({});
  const set = (patch: Partial<StatFilter>) => setFilter(f => ({ ...f, ...patch }));
  const filtered = useMemo(() => filterSchedules(schedules, filter), [schedules, filter]);
  const rows = useMemo(() => statutoryRows(filtered), [filtered]);
  const costCentres = [...new Set(schedules.map(s => s.costCentre))].sort();
  const byDate = (a: StatRow, b: StatRow) => (dir === 'asc' ? 1 : -1) * (a.date.localeCompare(b.date) || a.assetNumber.localeCompare(b.assetNumber, undefined, { numeric: true }));
  const classes = CLASS_ORDER.map(cls => ({ cls, rows: rows.filter(r => r.cls === cls).sort(byDate) })).filter(g => g.rows.length);
  const flatRows = [...rows].sort(byDate);
  const toggle = (c: AssetClass) => setCollapsed(prev => { const n = new Set(prev); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const num0 = (v: string) => v === '' ? undefined : Number(v);
  const sel = 'h-9 rounded-md border border-input bg-background px-2 text-sm';
  const total = sumRows(rows), bs = balanceSheet(rows);
  const f = (n: number) => money(n, cur);
  const num = (n: number, k?: AmountKey) => <td className={`p-2 text-right font-mono whitespace-nowrap ${k ? (AMOUNT_KEYS.indexOf(k) < 5 ? 'bg-primary/5' : AMOUNT_KEYS.indexOf(k) < 12 ? 'bg-accent/30' : 'bg-secondary/50') : ''} ${n < 0 ? 'text-destructive' : ''}`}>{f(n)}</td>;
  const method = (m: string) => t(m === 'none' ? 'No depreciation' : m === 'declining-balance' ? 'Declining balance' : 'Straight-line');

  const [lang, setLang] = useState<ReportLang>(settings.language === 'DE' ? 'DE' : 'EN');
  const isFiltered = Object.values(filter).some(v => v !== undefined && v !== '');
  const input = (m: ReportMode) => ({ rows, year, mode: m, dir, lang, filtered: isFiltered, settings });
  const run = (fn: () => void) => { try { fn(); } catch (e) { toast.error(t((e as Error).message)); } };
  const prior = useQuery({ queryKey: ['report', year - 1, 'prior', schedules, settings], queryFn: () => schedulesForYear(year - 1, settings) });
  const issues = useMemo(() => { if (!prior.data) return null; const allRows = statutoryRows(schedules);
    const views = (['summary', 'grouped', 'flat'] as const).map(m => { const tot = statutoryTable({ rows: allRows, mode: m, dir: 'asc', lang: 'EN' }).body.at(-1)!.cells.slice(-14) as number[]; return Object.fromEntries(AMOUNT_KEYS.map((k, i) => [k, tot[i]])); });
    return statutoryChecks(schedules, prior.data, views); }, [schedules, prior.data]);
  const kpis = [['Acquisition cost', total.costClose], ['Depreciation for the year', total.depr], ['Accumulated depreciation and impairment', total.accClose], ['Book value', total.nbvClose], ['31.12. prior year', total.nbvPrior]] as const;
  return <div className="space-y-6">
    {issues && (issues.length ? <div role="alert" className="rounded-lg border-2 border-destructive bg-destructive/10 p-3 text-sm text-destructive"><p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" />{t('Schedule controls')}: {issues.length}</p><ul className="mt-2 list-disc pl-6 space-y-0.5">{issues.slice(0, 20).map((i, n) => <li key={n}>{t(i.check === 'formula' ? 'Roll-forward formulas' : i.check === 'opening' ? 'Opening = prior-year closing' : 'View totals = monthly view')} — {t(i.scope)}: {t('Difference')} {f(i.diff)}</li>)}</ul></div>
      : <p className="flex items-center gap-2 text-sm text-primary"><CheckCircle2 className="h-4 w-4" />{t('All controls passed')}: {t('Roll-forward formulas')} · {t('Opening = prior-year closing')} · {t('View totals = monthly view')}</p>)}
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{kpis.map(([k, v]) => <div key={k} className="rounded-lg border border-border bg-card p-3"><p className="text-xs text-muted-foreground">{t(k)}{k === '31.12. prior year' ? ` (${t('Book value')})` : ''}</p><p className="mt-1 text-lg font-semibold font-mono text-right">{f(v)}</p><p className="text-[10px] text-right text-muted-foreground">{cur}</p></div>)}</div>
    <div className="flex flex-wrap items-end gap-3 rounded-md border border-border bg-card/50 p-3">
      <div className="flex flex-col gap-1"><Label className="text-xs">{t('Search inv. no., description, location, supplier, invoice')}</Label><Input className="w-64 h-9" value={filter.text || ''} onChange={e => set({ text: e.target.value })} /></div>
      <div className="flex flex-col gap-1"><Label className="text-xs">{t('Asset group')}</Label><select aria-label={t('Asset group')} className={sel} value={filter.cls || ''} onChange={e => set({ cls: e.target.value as AssetClass | '' })}><option value="">{t('All groups')}</option>{CLASS_ORDER.map(c => <option key={c} value={c}>{t(CLASS_LABEL[c])}</option>)}</select></div>
      <div className="flex flex-col gap-1"><Label className="text-xs">{t('Acquisition date from')}</Label><Input type="date" className="w-40 h-9" value={filter.from || ''} onChange={e => set({ from: e.target.value || undefined })} /></div>
      <div className="flex flex-col gap-1"><Label className="text-xs">{t('Acquisition date to')}</Label><Input type="date" className="w-40 h-9" value={filter.to || ''} onChange={e => set({ to: e.target.value || undefined })} /></div>
      <div className="flex flex-col gap-1"><Label className="text-xs">{t('Cost centre')}</Label><select aria-label={t('Cost centre')} className={sel} value={filter.costCentre || ''} onChange={e => set({ costCentre: e.target.value || undefined })}><option value="">{t('All cost centres')}</option>{costCentres.map(c => <option key={c}>{c}</option>)}</select></div>
      <div className="flex flex-col gap-1"><Label className="text-xs">{t('Price from')}</Label><Input type="number" min={0} className="w-32 h-9" value={filter.minPrice ?? ''} onChange={e => set({ minPrice: num0(e.target.value) })} /></div>
      <div className="flex flex-col gap-1"><Label className="text-xs">{t('Price to')}</Label><Input type="number" min={0} className="w-32 h-9" value={filter.maxPrice ?? ''} onChange={e => set({ maxPrice: num0(e.target.value) })} /></div>
      <div className="flex flex-col gap-1"><Label className="text-xs">{t('Status')}</Label><select aria-label={t('Status')} className={sel} value={filter.status || ''} onChange={e => set({ status: e.target.value as StatFilter['status'] })}><option value="">{t('All')}</option><option value="active">{t('Active')}</option><option value="fully">{t('Fully depreciated')}</option><option value="disposed">{t('Disposed')}</option></select></div>
      <Button variant="outline" size="sm" className="h-9" onClick={() => setFilter({})}>{t('Reset filters')}</Button>
      <p className="text-sm text-muted-foreground pb-2" aria-live="polite">{filtered.length} {t('of')} {schedules.length} {t('Assets')}</p>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="inline-flex rounded-md border border-border bg-muted p-1">{([['summary', 'Totals per group'], ['grouped', 'Assets per group'], ['flat', 'All assets']] as const).map(([v, l]) => <Button key={v} role="tab" aria-selected={mode === v} size="sm" variant={mode === v ? 'default' : 'ghost'} onClick={() => setMode(v)}>{t(l)}</Button>)}</div>
        {mode !== 'summary' && <Button variant="outline" size="sm" onClick={() => setDir(d => d === 'asc' ? 'desc' : 'asc')}>{dir === 'asc' ? <ArrowUp className="h-4 w-4 mr-1" /> : <ArrowDown className="h-4 w-4 mr-1" />}{t('Acquisition date')}</Button>}
        {mode === 'grouped' && <><Button variant="ghost" size="sm" onClick={() => setCollapsed(new Set())}>{t('Expand all')}</Button><Button variant="ghost" size="sm" onClick={() => setCollapsed(new Set(CLASS_ORDER))}>{t('Collapse all')}</Button></>}
      </div>
      <p className="text-sm text-muted-foreground">{t('Notes to the financial statements — based on IAS 16 and IAS 38')} · {cur}</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label={t('Report language')} className={sel} value={lang} onChange={e => setLang(e.target.value as ReportLang)}><option value="DE">Deutsch</option><option value="EN">English</option><option value="DEEN">DE / EN</option></select>
      <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => run(() => downloadStatutoryPDF(input(mode)))}><FileText className="h-4 w-4 mr-2" />PDF</Button>
      <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => run(() => printStatutory(input(mode)))}><Printer className="h-4 w-4 mr-2" />{t('Print')}</Button>
      <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => run(() => downloadStatutoryExcel(input(mode)))}><FileSpreadsheet className="h-4 w-4 mr-2" />Excel</Button>
      <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => run(() => downloadStatutoryPDF(input('summary')))}><FileText className="h-4 w-4 mr-2" />{t('Summary')}</Button>
      {isFiltered && <span className="rounded bg-accent px-2 py-1 text-xs text-accent-foreground">{t('Extract')}</span>}
    </div>
    <div className="rounded-lg border border-border bg-card overflow-auto max-h-[calc(100vh-240px)]">
      <table className="w-full text-xs">
        <thead className="bg-muted sticky top-0 z-10">
          <tr><th colSpan={4} className="p-2 text-left bg-muted"></th><th colSpan={5} className="p-2 border-l border-border">{t('Acquisition cost')}</th><th colSpan={7} className="p-2 border-l border-border">{t('Accumulated depreciation and impairment')}</th><th colSpan={2} className="p-2 border-l border-border">{t('Book value')}</th></tr>
          <tr>{['Inv #', 'Description', 'Location', 'Acquisition date'].map(h => <th key={h} className={`p-2 text-left whitespace-nowrap ${h === 'Inv #' ? 'sticky left-0 z-20 bg-muted w-24 min-w-24' : h === 'Description' ? 'sticky left-24 z-20 bg-muted' : ''}`}>{t(h)}</th>)}{HEAD.map((h, i) => <th key={h.key} className={`p-2 text-right whitespace-nowrap ${[0, 5, 12].includes(i) ? 'border-l border-border' : ''}`}>{t(h.label)}</th>)}</tr>
        </thead>
        <tbody>
          {mode === 'flat' && flatRows.map((r: StatRow, i: number) => <tr key={`${r.id}-${i}`} className="border-t border-border">
              <td className="p-2 whitespace-nowrap sticky left-0 bg-card w-24 min-w-24">{r.assetNumber || '–'}</td>
              <td className="p-2 sticky left-24 bg-card min-w-[180px]">{r.description}{r.fullyDepreciated && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{t('fully depreciated')}</span>}</td>
              <td className="p-2">{r.location || '–'}</td><td className="p-2 whitespace-nowrap">{dateLabel(r.date)}</td>
              {AMOUNT_KEYS.map(k => <Fragment key={k}>{num(r[k], k)}</Fragment>)}
            </tr>)}
          {mode !== 'flat' && classes.map(g => { const s = sumRows(g.rows), p = groupPolicy(g.rows), open = mode === 'grouped' && !collapsed.has(g.cls); return <Fragment key={g.cls}>
            <tr className="bg-secondary/60"><td colSpan={18} className="p-2 font-semibold">{mode === 'grouped' ? <button type="button" aria-expanded={open} className="inline-flex items-center gap-1" onClick={() => toggle(g.cls)}>{open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}{t(CLASS_LABEL[g.cls])} ({g.rows.length})</button> : t(CLASS_LABEL[g.cls])}<span className="ml-3 font-normal text-muted-foreground">{t('Measurement model')}: {t(p.model)} · {t('Depreciation method')}: {g.cls==='construction'?t('No depreciation'):p.methods.map(method).join(', ')} · {t('Useful life (years)')}: {g.cls==='construction'?'–':p.life || '–'} · {t('Rate')}: {g.cls==='construction'?'–':p.rate || '–'}</span></td></tr>
            {open && g.rows.map((r: StatRow, i: number) => <tr key={`${r.id}-${i}`} className="border-t border-border">
              <td className="p-2 whitespace-nowrap sticky left-0 bg-card w-24 min-w-24">{r.assetNumber || '–'}</td>
              <td className="p-2 sticky left-24 bg-card min-w-[180px]">{r.description}{r.fullyDepreciated && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{t('fully depreciated')}</span>}</td>
              <td className="p-2">{r.location || '–'}</td><td className="p-2 whitespace-nowrap">{dateLabel(r.date)}</td>
              {AMOUNT_KEYS.map(k => <Fragment key={k}>{num(r[k], k)}</Fragment>)}
            </tr>)}
            <tr className="border-t border-border font-semibold bg-muted/40"><td colSpan={4} className="p-2">{t('Subtotal')} {t(CLASS_LABEL[g.cls])}</td>{AMOUNT_KEYS.map(k => <Fragment key={k}>{num(s[k], k)}</Fragment>)}</tr>
          </Fragment>; })}
          <tr className="border-t-2 border-foreground font-bold"><td colSpan={4} className="p-2">{t('TOTAL')}</td>{AMOUNT_KEYS.map(k => <Fragment key={k}>{num(total[k], k)}</Fragment>)}</tr>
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
