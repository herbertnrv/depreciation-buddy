import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { db, closeYear, reopenYear, canCloseYear, missingFromClosedYear, localAssets } from '@/lib/local-db';
import { useSettings } from '@/lib/settings-context';
import { dateLabel } from '@/lib/asset-model';

export function YearClosing({ year }: { year: number }) {
  const { settings } = useSettings(); const de = settings.language === 'DE'; const qc = useQueryClient();
  const closed = useQuery({ queryKey: ['closed', year], queryFn: async () => (await db().closed_years.get(year)) ?? null });
  const last = useQuery({ queryKey: ['closed', 'last'], queryFn: async () => (await db().closed_years.orderBy('year').last())?.year ?? null });
  const missing = useQuery({ queryKey: ['closed', 'missing', year], queryFn: () => missingFromClosedYear(year), enabled: !!closed.data });
  const err = (e: unknown) => toast.error((e as Error).message);
  const allowed = canCloseYear(year);
  const onClose = async () => {
    if (!confirm(de ? `Jahr ${year} abschließen? Die Werte werden eingefroren; danach sind keine Zugänge, Änderungen oder Abgänge mit Datum in ${year} mehr möglich.` : `Close year ${year}? Figures will be frozen; afterwards no additions, changes or disposals dated in ${year} are allowed.`)) return;
    try { await closeYear(year); await qc.invalidateQueries(); toast.success(de ? `Jahr ${year} abgeschlossen` : `Year ${year} closed`); } catch (e) { err(e); }
  };
  const onReopen = async () => {
    const reason = prompt(de ? `Begründung für das Wiederöffnen von ${year}:` : `Reason for reopening ${year}:`);
    if (reason === null) return;
    if (!reason.trim()) { toast.error(de ? 'Bitte eine Begründung eingeben.' : 'Enter a reason for reopening the year.'); return; }
    if (!confirm(de ? `Jahr ${year} wieder öffnen? Vorher wird eine Sicherung heruntergeladen. Anlagen und gebuchte Monate bleiben unverändert.` : `Reopen year ${year}? A backup is downloaded first. Assets and posted months stay unchanged.`)) return;
    try {
      const json = await localAssets.exportJson();
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = `gastronoassets-before-reopen-${year}-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(url);
      await reopenYear(year, reason); await qc.invalidateQueries(); toast.success(de ? `Jahr ${year} wieder geöffnet` : `Year ${year} reopened`);
    } catch (e) { err(e); }
  };
  return <>
    {closed.data
      ? <><Button variant="outline" size="sm" disabled>{de ? 'Abgeschlossen' : 'Closed'}</Button>
          {last.data === year && <Button variant="outline" size="sm" onClick={onReopen}>{de ? 'Jahr wieder öffnen' : 'Reopen year'}</Button>}</>
      : <Button variant="outline" size="sm" disabled={!allowed} title={allowed ? undefined : (de ? `Erst nach dem 31.12.${year} möglich` : `Available after 31.12.${year}`)} onClick={onClose}>{de ? 'Jahr abschließen' : 'Close year'}</Button>}
    {!!missing.data?.length && <div role="alert" className="basis-full rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
      <p className="font-semibold">{de ? `${missing.data.length} Anlage(n) aus dem Bestand fehlen im abgeschlossenen Jahr ${year}:` : `${missing.data.length} asset(s) from the register are missing from closed year ${year}:`}</p>
      <ul className="list-disc pl-5">{missing.data.map(a => <li key={a.id}>{a.asset_number || '–'} · {a.description} · {dateLabel(a.purchase_date)}</li>)}</ul>
      {last.data === year && <p>{de ? 'Öffnen Sie das Jahr wieder und schließen Sie es erneut ab, damit diese Anlagen enthalten sind.' : 'Reopen the year and close it again to include these assets.'}</p>}
    </div>}
  </>;
}
