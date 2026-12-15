import { Card, fieldClass, labelClass } from "@/components/ui";
import type { HarvestSettings } from "@/server/data/harvest";

/** Surcharge, minimum benefit and whether to use the LTCG exemption. A plain GET form. */
export function HarvestSettingsForm({ settings }: { settings: HarvestSettings }) {
  return (
    <form method="get" className="grid items-end gap-4 sm:grid-cols-4">
      <div>
        <label className={labelClass} htmlFor="hv-surcharge">Surcharge on capital gains</label>
        <select id="hv-surcharge" name="surcharge" defaultValue={String(settings.surcharge)} className={fieldClass}>
          <option value="0">None (income up to Rs 50 lakh)</option>
          <option value="0.1">10% (Rs 50 lakh to 1 crore)</option>
          <option value="0.15">15% (above Rs 1 crore, the cap)</option>
        </select>
      </div>
      <div>
        <label className={labelClass} htmlFor="hv-min">Smallest benefit worth a trade (Rs)</label>
        <input id="hv-min" name="min" type="number" min={0} step={100} defaultValue={settings.minBenefit} className={fieldClass} />
      </div>
      <div>
        <label className={labelClass} htmlFor="hv-ex">LTCG exemption</label>
        <select id="hv-ex" name="exemption" defaultValue={settings.useExemption ? "on" : "off"} className={fieldClass}>
          <option value="on">Also suggest gain harvesting</option>
          <option value="off">Only book losses</option>
        </select>
      </div>
      <button type="submit" className="h-10 rounded-lg bg-brand-navy px-4 text-sm font-semibold text-white hover:bg-brand-royal">
        Work it out again
      </button>
    </form>
  );
}

const RISKS: [string, string][] = [
  ["Price gap overnight", "Between selling today and buying tomorrow the price can move either way. The 1% column shows the money at stake for a 1% move. Harvest when the benefit clearly beats that risk."],
  ["Buy back on the next trading day, never the same day", "A sale and a purchase of the same share in the same account on one day are squared off as intraday (speculative), so no capital loss or gain is booked. The buy-back stays locked until 9:15 AM on the next weekday."],
  ["Settlement and funds", "Sales settle T+1. Angel credits most of the sale value on the day of sale; the buy-back is checked against Angel's live funds like any other buy, so keep the cash in the account."],
  ["Holding period restarts", "Shares bought back start a new holding period. Gains on them are short-term (20%) for the next 12 months. Loss harvesting mostly defers tax: the lower buy-back cost means a larger gain later, usually taxed at 12.5% or covered by a future year's exemption."],
  ["FIFO is fixed by law", "Angel's depository delivers the oldest shares first. A loss in a recent lot can only be booked by selling the older lots before it, which is why some suggestions sell more than the losing lot."],
  ["Anti-avoidance", "India has no wash-sale rule for shares, and a genuine sale with delivery followed by a purchase the next day is generally accepted. The general anti-avoidance rule applies only where the tax benefit in the year exceeds Rs 3 crore. Dividend and bonus stripping rules can disallow a loss on shares bought shortly before a record date and sold soon after: check those lots with your CA."],
  ["Each member is a separate taxpayer", "Gains and losses never cross between PANs, and the Rs 1,25,000 exemption is per person. Watch clubbing: income on shares gifted to a spouse or a minor child is taxed in the giver's hands."],
  ["DDPI or e-DIS", "Selling from the demat needs DDPI (or an e-DIS TPIN authorisation) on each account. Without it Angel rejects the sell order, and the reason shows on the order."],
  ["Brought-forward losses and other income", "The plan uses this year's sales in our books only. Losses carried forward from earlier years, gains in other demats or mutual funds, and the basic-exemption shortfall change the result. Confirm the final plan with your CA."],
];

export function HarvestRisks() {
  return (
    <Card title="Before you harvest" description="Rules checked on 15 Dec 2026 for tax year 2026-27 (Income-tax Act, 2025: STCG 20% under s.196, LTCG 12.5% above Rs 1,25,000 under s.198, set-off and 8-year carry-forward unchanged). Estimates, not tax advice.">
      <dl className="grid gap-4 md:grid-cols-2">
        {RISKS.map(([title, body]) => (
          <div key={title} className="rounded-lg border border-slate-100 p-4">
            <dt className="text-sm font-semibold text-ink">{title}</dt>
            <dd className="mt-1 text-[13px] leading-5 text-muted">{body}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
