import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, Calculator, Download, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';

import { apiClient } from '@/services/apiClient';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

export function ReportsPage() {
  const [scope, setScope] = useState<'all' | 'realized'>('all');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [materialsCost, setMaterialsCost] = useState('0');
  const [manufacturingCost, setManufacturingCost] = useState('0');
  const [overheadCost, setOverheadCost] = useState('0');
  const [otherExpense, setOtherExpense] = useState('0');

  const reportQuery = useQuery({
    queryKey: ['reports-summary'],
    queryFn: () => apiClient.getReportsSummary(),
  });

  const pnlQuery = useQuery({
    queryKey: ['profit-loss', scope],
    queryFn: () => apiClient.getProfitLossReport(scope),
  });

  const counts = (reportQuery.data?.counts as Record<string, number>) ?? {};
  const audit = (reportQuery.data?.recent_audit as Array<Record<string, unknown>>) ?? [];
  const pnl = pnlQuery.data;
  const pnlSummary = pnl?.summary;
  const pnlItems = pnl?.items ?? [];

  const handleLoadIntoCalculator = (itemId: string) => {
    const found = pnlItems.find((r) => r.id === itemId);
    if (!found) return;
    setSellingPrice(String(found.revenue_pre_tax));
    setMaterialsCost(String(found.materials_cost));
    setManufacturingCost(String(found.manufacturing_cost));
    setOverheadCost(String(found.logistics_overhead_cost));
    setOtherExpense('0');
  };

  const handleExportCsv = () => {
    if (!pnlItems.length) return;
    const headers = [
      'Project Code',
      'Project Name',
      'Customer',
      'Reference',
      'Status',
      'Currency',
      'Revenue (Pre-Tax)',
      'Tax Amount',
      'Materials Cost',
      'Manufacturing & Labour Cost',
      'Packaging, Transport & Overhead',
      'Total Cost',
      'Gross Profit',
      'Net Profit / Loss',
      'Net Margin (%)',
      'Outcome',
    ];
    const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = pnlItems.map((r) =>
      [
        r.project_code ?? '',
        r.project_name ?? '',
        r.customer_name ?? '',
        r.reference,
        r.status,
        r.currency,
        r.revenue_pre_tax.toFixed(2),
        r.tax_amount.toFixed(2),
        r.materials_cost.toFixed(2),
        r.manufacturing_cost.toFixed(2),
        r.logistics_overhead_cost.toFixed(2),
        r.total_cost.toFixed(2),
        r.gross_profit.toFixed(2),
        r.net_profit.toFixed(2),
        r.margin_pct.toFixed(2),
        r.outcome.toUpperCase(),
      ]
        .map(escapeCsv)
        .join(','),
    );
    const csv = [headers.map(escapeCsv).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `conveyoriq_profit_loss_${scope}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const calcRevenue = Number(sellingPrice) || 0;
  const calcDirect = (Number(materialsCost) || 0) + (Number(manufacturingCost) || 0);
  const calcOverhead = (Number(overheadCost) || 0) + (Number(otherExpense) || 0);
  const calcTotalCost = calcDirect + calcOverhead;
  const calcGrossProfit = calcRevenue - calcDirect;
  const calcNetProfit = calcRevenue - calcTotalCost;
  const calcMarginPct = calcRevenue > 0 ? (calcNetProfit / calcRevenue) * 100 : 0;
  const calcMarkupPct = calcTotalCost > 0 ? (calcNetProfit / calcTotalCost) * 100 : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-accent-600" />
          <h1 className="text-sm font-semibold text-steel-900">
            Profit & Loss (P&L) Statement & Operational Reports
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded border border-steel-300 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`rounded px-2.5 py-1 font-medium ${
                scope === 'all' ? 'bg-accent-600 text-white' : 'text-steel-700 hover:bg-steel-100'
              }`}
            >
              All Projects & Quotes
            </button>
            <button
              type="button"
              onClick={() => setScope('realized')}
              className={`rounded px-2.5 py-1 font-medium ${
                scope === 'realized' ? 'bg-accent-600 text-white' : 'text-steel-700 hover:bg-steel-100'
              }`}
            >
              Confirmed (Approved / Issued)
            </button>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={pnlItems.length === 0}
            onClick={handleExportCsv}
          >
            <Download className="h-3.5 w-3.5" />
            Export P&L CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              reportQuery.refetch();
              pnlQuery.refetch();
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Profit & Loss KPI Summary */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <Card className="p-3.5">
          <div className="text-[11px] uppercase text-steel-500">Total Revenue (Pre-Tax)</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-steel-900">
            INR {(pnlSummary?.total_revenue_pre_tax ?? 0).toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-steel-500">
            Incl. Taxes: INR {(pnlSummary?.total_billed ?? 0).toLocaleString()}
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="text-[11px] uppercase text-steel-500">Total Manufacturing & Overhead Cost</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-steel-900">
            INR {(pnlSummary?.total_cost ?? 0).toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-steel-500">
            Direct: INR {(pnlSummary?.direct_cost ?? 0).toLocaleString()} • Overhead: INR{' '}
            {(pnlSummary?.overhead_cost ?? 0).toLocaleString()}
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="flex items-center justify-between text-[11px] uppercase text-steel-500">
            <span>Net Profit / Loss</span>
            {(pnlSummary?.net_profit ?? 0) >= 0 ? (
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            ) : (
              <TrendingDown className="h-4 w-4 text-red-600" />
            )}
          </div>
          <div
            className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
              (pnlSummary?.net_profit ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {(pnlSummary?.net_profit ?? 0) >= 0 ? '+' : '-'}INR{' '}
            {Math.abs(pnlSummary?.net_profit ?? 0).toLocaleString()}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px]">
            <Badge
              tone={
                pnlSummary?.outcome === 'profit'
                  ? 'green'
                  : pnlSummary?.outcome === 'loss'
                    ? 'red'
                    : 'neutral'
              }
            >
              {(pnlSummary?.outcome ?? 'break_even').replace('_', ' ').toUpperCase()}
            </Badge>
            <span className="text-steel-600">
              Margin: {(pnlSummary?.net_margin_pct ?? 0).toFixed(2)}%
            </span>
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="text-[11px] uppercase text-steel-500">Gross Profit & Record Split</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-accent-700">
            INR {(pnlSummary?.gross_profit ?? 0).toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-steel-500">
            Profitable: {pnlSummary?.profitable_count ?? 0} • Loss: {pnlSummary?.loss_count ?? 0}
          </div>
        </Card>
      </div>

      {/* Detailed P&L Ledger + Interactive P&L Calculator */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card className="p-4 xl:col-span-8">
          <div className="mb-2 flex items-center justify-between border-b border-steel-200 pb-2">
            <h2 className="text-xs font-semibold text-steel-900">
              Project & Quotation Profit & Loss Breakdown ({pnlItems.length})
            </h2>
            <span className="text-[11px] text-steel-500">
              Materials: INR {(pnlSummary?.materials_cost ?? 0).toLocaleString()} • Mfg/Labour: INR{' '}
              {(pnlSummary?.manufacturing_cost ?? 0).toLocaleString()} • Log/OH: INR{' '}
              {(pnlSummary?.logistics_overhead_cost ?? 0).toLocaleString()}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                  <th className="px-2 py-2">Project / Customer</th>
                  <th className="px-2 py-2">Ref & Status</th>
                  <th className="px-2 py-2 text-right">Revenue</th>
                  <th className="px-2 py-2 text-right">Total Cost</th>
                  <th className="px-2 py-2 text-right">Profit / Loss</th>
                  <th className="px-2 py-2 text-right">Margin</th>
                  <th className="px-2 py-2">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-steel-200">
                {pnlItems.map((row) => (
                  <tr key={row.id} className="hover:bg-steel-50">
                    <td className="px-2 py-2">
                      <div className="font-medium text-steel-900">
                        {row.project_code || '—'} {row.project_name ? `• ${row.project_name}` : ''}
                      </div>
                      <div className="text-[10px] text-steel-500">{row.customer_name || '—'}</div>
                    </td>
                    <td className="px-2 py-2">
                      <div className="font-mono">{row.reference}</div>
                      <div className="text-[10px] text-steel-500">{row.status}</div>
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums">
                      {row.currency} {row.revenue_pre_tax.toLocaleString()}
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums">
                      {row.currency} {row.total_cost.toLocaleString()}
                    </td>
                    <td
                      className={`px-2 py-2 text-right font-mono font-semibold tabular-nums ${
                        row.net_profit >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {row.net_profit >= 0 ? '+' : '-'}
                      {row.currency} {Math.abs(row.net_profit).toLocaleString()}
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums">
                      {row.margin_pct.toFixed(1)}%
                    </td>
                    <td className="px-2 py-2">
                      <Badge
                        tone={
                          row.outcome === 'profit'
                            ? 'green'
                            : row.outcome === 'loss'
                              ? 'red'
                              : 'neutral'
                        }
                      >
                        {row.outcome === 'profit'
                          ? 'PROFIT'
                          : row.outcome === 'loss'
                            ? 'LOSS'
                            : 'BREAK-EVEN'}
                      </Badge>
                    </td>
                  </tr>
                ))}
                {pnlItems.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-2 py-6 text-center text-steel-500">
                      No cost estimates or quotations available for Profit & Loss analysis yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-4 text-xs xl:col-span-4">
          <div className="mb-2 flex items-center gap-1.5 border-b border-steel-200 pb-2 text-sm font-semibold text-steel-900">
            <Calculator className="h-4 w-4 text-accent-600" />
            Quick Profit & Loss Calculator
          </div>
          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-steel-700">
                Prefill from Project / Quotation (Optional)
              </label>
              <select
                defaultValue=""
                onChange={(e) => handleLoadIntoCalculator(e.target.value)}
                className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs"
              >
                <option value="">Enter custom figures or load record...</option>
                {pnlItems.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.project_code || r.reference} • {r.reference}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-steel-700">
                Selling Price / Revenue (Pre-Tax INR)
              </label>
              <Input type="number" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-steel-700">
                  Materials & Bought-Out
                </label>
                <Input type="number" value={materialsCost} onChange={(e) => setMaterialsCost(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-steel-700">
                  Mfg, Labour & Engg
                </label>
                <Input type="number" value={manufacturingCost} onChange={(e) => setManufacturingCost(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-steel-700">
                  Overhead & Logistics
                </label>
                <Input type="number" value={overheadCost} onChange={(e) => setOverheadCost(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-steel-700">
                  Other / Site Expenses
                </label>
                <Input type="number" value={otherExpense} onChange={(e) => setOtherExpense(e.target.value)} />
              </div>
            </div>

            <div className="space-y-1 rounded border border-steel-200 bg-steel-50 p-3">
              <div className="flex justify-between">
                <span className="text-steel-600">Total Cost (Break-even Price):</span>
                <span className="font-mono font-medium">INR {calcTotalCost.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-steel-600">Gross Profit (before Overhead):</span>
                <span className="font-mono font-medium">INR {calcGrossProfit.toLocaleString()}</span>
              </div>
              <div className="flex justify-between border-t border-steel-200 pt-1 text-sm font-semibold">
                <span>Net {calcNetProfit >= 0 ? 'Profit' : 'Loss'}:</span>
                <span className={calcNetProfit >= 0 ? 'font-mono text-emerald-700' : 'font-mono text-red-700'}>
                  {calcNetProfit >= 0 ? '+' : '-'}INR {Math.abs(calcNetProfit).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-[11px] text-steel-600">
                <span>Net Margin: {calcMarginPct.toFixed(2)}%</span>
                <span>Markup on Cost: {calcMarkupPct.toFixed(2)}%</span>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Operational Counts & Recent Audit */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Object.entries(counts).map(([k, v]) => (
          <Card key={k} className="p-3.5">
            <div className="text-[11px] uppercase text-steel-500">{k.replace(/_/g, ' ')}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-steel-900">{v}</div>
          </Card>
        ))}
        <Card className="p-3.5">
          <div className="text-[11px] uppercase text-steel-500">Quotation Pipeline Value</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-accent-700">
            INR {Number(reportQuery.data?.quotation_pipeline_value ?? 0).toLocaleString()}
          </div>
        </Card>
      </div>

      <Card className="p-4">
        <h2 className="mb-2 border-b border-steel-200 pb-2 text-xs font-semibold text-steel-900">
          Recent Central Audit Trail
        </h2>
        <div className="space-y-1.5 text-xs">
          {audit.map((a) => (
            <div key={String(a.id)} className="flex items-center justify-between rounded bg-steel-50 px-2.5 py-1.5">
              <span>
                <Badge tone="blue">{String(a.action)}</Badge>{' '}
                <span className="ml-1.5 text-steel-700">{String(a.entity_type)}</span>
              </span>
              <span className="text-steel-500">
                {String(a.actor_username || 'system')} • {String(a.created_at).slice(0, 19).replace('T', ' ')}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
