import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useT } from '@/lib/i18n';
import { dateLabel } from '@/lib/asset-model';
import { assignAssetNumbers } from '@/lib/local-db';
import { ASSETS_QUERY_KEY } from '@/lib/use-assets';
import { proposeNumbers } from '@/lib/statutory-schedule';
import type { AssetInput } from '@/lib/depreciation';

export function NumberAssets({ assets }: { assets: AssetInput[] }) {
  const t = useT(), qc = useQueryClient(); const [plan, setPlan] = useState<ReturnType<typeof proposeNumbers> | null>(null); const [busy, setBusy] = useState(false);
  const missing = assets.filter(a => !(a.asset_number || '').trim()).length;
  return <>
    <Button variant="outline" disabled={!missing} onClick={() => setPlan(proposeNumbers(assets))}>{t('Assign missing asset numbers')} ({missing})</Button>
    <Dialog open={!!plan} onOpenChange={o => { if (!o) setPlan(null); }}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader><DialogTitle>{t('Assign missing asset numbers')}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{t('Closed-year figures stay unchanged; only the number field is filled.')}</p>
        <div className="overflow-auto border border-border rounded-md"><table className="w-full text-sm"><thead className="bg-muted sticky top-0"><tr><th className="p-2 text-left">{t('Purchased')}</th><th className="p-2 text-left">{t('Category')}</th><th className="p-2 text-left">{t('Description')}</th><th className="p-2 text-left">{t('Location')}</th><th className="p-2 text-left">{t('Asset number')}</th></tr></thead>
          <tbody>{plan?.map(p => <tr key={p.id} className="border-t border-border"><td className="p-2 whitespace-nowrap">{dateLabel(p.purchase_date)}</td><td className="p-2">{p.category}</td><td className="p-2">{p.description}</td><td className="p-2">{p.location || '–'}</td><td className="p-2 font-mono">{p.number}</td></tr>)}</tbody></table>
          {plan?.length === 0 && <p className="p-3 text-sm">{t('No assets without number.')}</p>}</div>
        <DialogFooter><Button variant="outline" onClick={() => setPlan(null)}>{t('Cancel')}</Button><Button disabled={busy || !plan?.length} onClick={async () => { setBusy(true); try { await assignAssetNumbers(plan!); await qc.invalidateQueries({ queryKey: ASSETS_QUERY_KEY, refetchType: 'all' }); toast.success(`${t('Numbers assigned')}: ${plan!.length}`); setPlan(null); } catch (e) { toast.error(t((e as Error).message)); } finally { setBusy(false); } }}>{t('Assign numbers')} ({plan?.length || 0})</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
