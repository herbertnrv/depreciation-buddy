import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { money, dateLabel, type Settings } from './asset-model';
import { translate } from './i18n';
import { numberFormat } from './report-export';
import { CLASS_ORDER, CLASS_LABEL, AMOUNT_KEYS, sumRows, groupPolicy, balanceSheet, type StatRow, type AssetClass } from './statutory-schedule';

export type ReportLang = 'DE' | 'EN' | 'DEEN';
export type ReportMode = 'summary' | 'grouped' | 'flat';
export type StatReportInput = { rows: StatRow[]; year: number; mode: ReportMode; dir: 'asc' | 'desc'; lang: ReportLang; filtered: boolean; settings: Settings };
export function label(en: string, lang: ReportLang) { const de = translate(en, 'DE'); return lang === 'EN' ? en : lang === 'DE' ? de : de === en ? en : `${de} / ${en}`; }
const AMOUNT_HEAD = ['01.01.', 'Additions', 'Disposals', 'Transfers', '31.12.', '01.01.', 'Depreciation for the year', 'Impairment', 'Reversal', 'Disposals', 'Transfers', '31.12.', '31.12.', '31.12. prior year'];
export const BLOCKS = [{ en: 'Acquisition cost', span: 5 }, { en: 'Accumulated depreciation and impairment', span: 7 }, { en: 'Book value', span: 2 }];
export type BodyRow = { kind: 'group' | 'asset' | 'subtotal' | 'total'; cells: (string | number)[] };

/** Pure table model used by PDF, print and Excel: no month columns; summary mode contains only group subtotals and the total. */
export function statutoryTable({ rows, mode, dir, lang }: Pick<StatReportInput, 'rows' | 'mode' | 'dir' | 'lang'>) {
  const L = (s: string) => label(s, lang);
  const lead = mode === 'summary' ? [L('Asset group')] : [L('Inv #'), L('Description'), L('Location'), L('Acquisition date')];
  const amounts = (r: Record<(typeof AMOUNT_KEYS)[number], number>) => AMOUNT_KEYS.map(k => r[k]);
  const pad = (text: string) => mode === 'summary' ? [text] : ['', text, '', ''];
  const asset = (r: StatRow): BodyRow => ({ kind: 'asset', cells: [r.assetNumber || '–', r.description + (r.fullyDepreciated ? ` (${L('fully depreciated')})` : ''), r.location || '–', dateLabel(r.date), ...amounts(r)] });
  const by = (a: StatRow, b: StatRow) => (dir === 'asc' ? 1 : -1) * (a.date.localeCompare(b.date) || a.assetNumber.localeCompare(b.assetNumber, undefined, { numeric: true }));
  const body: BodyRow[] = [];
  if (mode === 'flat') body.push(...[...rows].sort(by).map(asset));
  else for (const cls of CLASS_ORDER) { const g = rows.filter(r => r.cls === cls).sort(by); if (!g.length) continue;
    if (mode === 'grouped') { body.push({ kind: 'group', cells: [L(CLASS_LABEL[cls])] }); body.push(...g.map(asset)); body.push({ kind: 'subtotal', cells: [...pad(`${L('Subtotal')} ${L(CLASS_LABEL[cls])}`), ...amounts(sumRows(g))] }); }
    else body.push({ kind: 'subtotal', cells: [L(CLASS_LABEL[cls]), ...amounts(sumRows(g))] }); }
  body.push({ kind: 'total', cells: [...pad(L('TOTAL')), ...amounts(sumRows(rows))] });
  return { lead, amountHead: AMOUNT_HEAD.map(L), body };
}
export function title(year: number, lang: ReportLang) { return lang === 'DE' ? `Anlagespiegel zum 31.12.${year}` : lang === 'EN' ? `Fixed Asset Schedule as at 31.12.${year}` : `Anlagespiegel zum 31.12.${year} / Fixed Asset Schedule`; }
function notes(rows: StatRow[], lang: ReportLang) {
  const L = (s: string) => label(s, lang);
  return CLASS_ORDER.map(cls => ({ cls, rows: rows.filter(r => r.cls === cls) })).filter(g => g.rows.length).map(({ cls, rows: g }) => { const p = groupPolicy(g), c = cls === 'construction';
    return [L(CLASS_LABEL[cls]), L(p.model), c ? L('No depreciation') : p.methods.map(m => L(m === 'none' ? 'No depreciation' : m === 'declining-balance' ? 'Declining balance' : 'Straight-line')).join(', '), c ? '–' : p.life || '–', c ? '–' : p.rate || '–']; });
}
const BLOCK_FILL: [number, number, number][] = [[232, 240, 236], [240, 236, 228], [228, 234, 242]];
const BLOCK_HEAD: [number, number, number][] = [[52, 84, 70], [110, 86, 52], [52, 72, 110]];
export function statutoryPDF(input: StatReportInput) {
  const { rows, year, mode, lang, filtered, settings } = input, L = (s: string) => label(s, lang), cur = settings.reportingCurrency;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: mode === 'summary' ? 'a4' : 'a3' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), m = 28;
  const { lead, amountHead, body } = statutoryTable(input), nLead = lead.length;
  const printed = dateLabel(new Date().toISOString().slice(0, 10));
  const header = () => { doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(title(year, lang), m, 36);
    doc.setFontSize(10); doc.text(settings.companyName, W - m, 36, { align: 'right' }); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    doc.text(`${L('Currency')}: ${cur} · ${L(mode === 'summary' ? 'Totals per group' : mode === 'grouped' ? 'Assets per group' : 'All assets')}`, m, 52);
    doc.text(`${L('Printed')}: ${printed}`, W - m, 52, { align: 'right' });
    if (filtered) { doc.setFont('helvetica', 'bold'); doc.setTextColor(170, 40, 40); doc.text(lang === 'DE' ? 'Auszug' : lang === 'EN' ? 'Extract' : 'Auszug / Extract', W / 2, 36, { align: 'center' }); doc.setTextColor(0); doc.setFont('helvetica', 'normal'); } };
  const blockOf = (col: number) => col < nLead ? -1 : col < nLead + 5 ? 0 : col < nLead + 12 ? 1 : 2;
  const n = (v: string | number) => typeof v === 'number' ? money(v, cur) : v;
  autoTable(doc, {
    head: [[{ content: '', colSpan: nLead }, ...BLOCKS.map((b, i) => ({ content: L(b.en), colSpan: b.span, styles: { halign: 'center' as const, fillColor: BLOCK_HEAD[i] } }))], [...lead, ...amountHead]],
    body: body.map(r => r.kind === 'group' ? [{ content: String(r.cells[0]), colSpan: nLead + 14, styles: { fontStyle: 'bold' as const, fillColor: [214, 222, 218] as [number, number, number] } }] : r.cells.map(n)),
    startY: 64, margin: { top: 64, bottom: 40, left: m, right: m }, tableWidth: W - 2 * m, showHead: 'everyPage', theme: 'grid',
    styles: { fontSize: mode === 'summary' ? 7 : 7.5, cellPadding: 3, lineColor: [210, 210, 210], lineWidth: .3, overflow: 'linebreak' }, headStyles: { fillColor: [45, 55, 50], fontSize: 7 },
    columnStyles: Object.fromEntries(Array.from({ length: 14 }, (_, i) => [nLead + i, { halign: 'right' as const }])),
    didParseCell: d => { const b = blockOf(d.column.index), kind = body[d.row.index]?.kind;
      if (d.section === 'head' && d.row.index === 1 && b >= 0) { d.cell.styles.fillColor = BLOCK_HEAD[b]; d.cell.styles.halign = 'right'; }
      if (d.section === 'body' && kind !== 'group') { if (b >= 0) d.cell.styles.fillColor = BLOCK_FILL[b]; if (kind === 'subtotal' || kind === 'total') d.cell.styles.fontStyle = 'bold'; if (kind === 'total') d.cell.styles.lineWidth = { top: 1.2, bottom: .3, left: .3, right: .3 }; if (String(d.cell.raw).startsWith('(')) d.cell.styles.textColor = [180, 35, 35]; } },
    didDrawPage: header,
  });
  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  const bs = balanceSheet(rows).filter(b => b.cost || b.priorCost);
  autoTable(doc, { head: [[L('Balance sheet presentation'), `31.12.${year}`, `31.12.${year - 1}`]], startY: y, margin: { left: m, right: m, top: 64, bottom: 40 }, tableWidth: Math.min(460, W - 2 * m), theme: 'grid', styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [45, 55, 50] }, columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } },
    body: bs.flatMap(b => [[{ content: L(CLASS_LABEL[b.cls as AssetClass]), colSpan: 3, styles: { fontStyle: 'bold' as const } }], [L('Cost'), n(b.cost), n(b.priorCost)], [L('Less accumulated depreciation and impairment'), n(-b.acc), n(-b.priorAcc)], [{ content: L('Book value'), styles: { fontStyle: 'bold' as const } }, { content: String(n(b.nbv)), styles: { fontStyle: 'bold' as const } }, { content: String(n(b.priorNbv)), styles: { fontStyle: 'bold' as const } }]]), didDrawPage: header });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  autoTable(doc, { head: [[L('Asset group'), L('Measurement model'), L('Depreciation method'), L('Useful life (years)'), L('Rate')]], body: notes(rows, lang), startY: y, margin: { left: m, right: m, top: 64, bottom: 40 }, tableWidth: Math.min(640, W - 2 * m), theme: 'grid', styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [45, 55, 50] }, didDrawPage: header });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 50;
  if (y > H - 70) { doc.addPage(); header(); y = 120; }
  const sw = (W - 2 * m - 40) / 3; doc.setFontSize(8.5);
  ['Prepared by', 'Reviewed by', 'Approved by'].forEach((s, i) => { const x = m + i * (sw + 20); doc.line(x, y, x + sw, y); doc.text(`${L(s)} · ${L('Place, Date')}`, x, y + 12); });
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); doc.setFontSize(8); doc.text(`${L('Page')} ${p} ${L('of')} ${pages}`, W - m, H - 18, { align: 'right' }); doc.text(`${settings.companyName} · ${title(year, lang)}`, m, H - 18); }
  return doc;
}
const fileBase = (i: StatReportInput) => `${i.lang === 'EN' ? 'fixed-asset-schedule' : 'anlagespiegel'}-${i.year}${i.mode === 'summary' ? '-summary' : ''}${i.filtered ? '-extract' : ''}`;
export function downloadStatutoryPDF(i: StatReportInput) { statutoryPDF(i).save(`${fileBase(i)}.pdf`); }
export function printStatutory(i: StatReportInput) { const doc = statutoryPDF(i); doc.autoPrint(); const win = window.open(doc.output('bloburl'), '_blank'); if (!win) throw new Error('Allow a print window to open.'); }
export function statutoryWorkbook(i: StatReportInput) {
  const L = (s: string) => label(s, i.lang), { lead, amountHead, body } = statutoryTable(i), nLead = lead.length;
  const aoa: (string | number)[][] = [[title(i.year, i.lang)], [i.settings.companyName], [`${L('Currency')}: ${i.settings.reportingCurrency}${i.filtered ? ` · ${i.lang === 'DE' ? 'Auszug' : i.lang === 'EN' ? 'Extract' : 'Auszug / Extract'}` : ''}`], [],
    [...Array(nLead).fill(''), ...BLOCKS.flatMap(b => [L(b.en), ...Array(b.span - 1).fill('')])], [...lead, ...amountHead], ...body.map(r => r.cells)];
  aoa.push([], [L('Balance sheet presentation'), `31.12.${i.year}`, `31.12.${i.year - 1}`]);
  for (const b of balanceSheet(i.rows).filter(b => b.cost || b.priorCost)) aoa.push([L(CLASS_LABEL[b.cls])], [L('Cost'), b.cost, b.priorCost], [L('Less accumulated depreciation and impairment'), -b.acc, -b.priorAcc], [L('Book value'), b.nbv, b.priorNbv]);
  aoa.push([], [L('Asset group'), L('Measurement model'), L('Depreciation method'), L('Useful life (years)'), L('Rate')], ...notes(i.rows, i.lang), [], [L('Prepared by'), '', L('Reviewed by'), '', L('Approved by')]);
  const ws = XLSX.utils.aoa_to_sheet(aoa), fmt = numberFormat(i.settings);
  for (const [addr, cell] of Object.entries(ws)) if (!addr.startsWith('!') && (cell as XLSX.CellObject).t === 'n') (cell as XLSX.CellObject).z = fmt;
  let c = nLead; ws['!merges'] = BLOCKS.map(b => { const r = { s: { r: 4, c }, e: { r: 4, c: c + b.span - 1 } }; c += b.span; return r; });
  ws['!cols'] = [...(nLead === 1 ? [{ wch: 44 }] : [{ wch: 12 }, { wch: 36 }, { wch: 16 }, { wch: 12 }]), ...Array(14).fill({ wch: 15 })];
  ws['!views'] = [{ state: 'frozen', xSplit: nLead === 1 ? 1 : 2, ySplit: 6 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Anlagespiegel'); return wb;
}
export function downloadStatutoryExcel(i: StatReportInput) { XLSX.writeFile(statutoryWorkbook(i), `${fileBase(i)}.xlsx`); }
