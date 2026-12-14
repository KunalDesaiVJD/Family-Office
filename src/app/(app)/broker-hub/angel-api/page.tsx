import type { Metadata } from "next";

import { ApiProfileForm } from "@/components/angel/ApiProfileForm";
import { CopyValue, SummaryActions } from "@/components/angel/CopyButtons";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { ROUTES } from "@/config/routes";
import { requireSession } from "@/server/auth/session";
import { angelSummaryText, getAngelApiDetails } from "@/server/data/angelApi";

export const metadata: Metadata = { title: "Angel API details" };

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-3 last:border-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="flex items-center gap-3 text-right text-sm font-medium text-ink">
        <span className="tabular-nums">{value || <span className="font-normal text-muted">Not set</span>}</span>
        <CopyValue value={value} />
      </dd>
    </div>
  );
}

export default async function AngelApiPage() {
  const [{ user }, details] = await Promise.all([requireSession(), getAngelApiDetails()]);
  const isAdmin = user.role === "family_admin";
  const primary = details.accounts.find((a) => a.linkedOnOfficePc) ?? details.accounts[0];
  const family = details.accounts.filter((a) => a !== primary);
  const summary = angelSummaryText(details);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub"
        title="Angel API details"
        description="What Angel One needs to map the family's accounts to the office static IP. Copy it or download it and send it to Angel. API keys, secrets, MPINs and TOTP seeds are never shown here; they stay in the office PC's vault."
        actions={<Button variant="outline" href={ROUTES.brokerHub}>Back to Broker Hub</Button>}
      />

      {!primary ? (
        <EmptyState title="No Angel account yet" description="Angel accounts appear here once they are added in Master Data." />
      ) : (
        <>
          <Card title="Send this to Angel" description="Everything below, in one block of text." action={<SummaryActions text={summary} />}>
            <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm leading-6 text-ink">{summary}</pre>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Office connection" description="The office PC places every order from this IP.">
              <dl>
                <Row label="Primary static IP" value={details.staticIp} />
                <Row label="Backup static IP" value={primary.backupStaticIp} />
              </dl>
            </Card>
            <Card
              title="Primary account (API owner)"
              action={primary.linkedOnOfficePc ? <Badge tone="success" dot>Linked on the office PC</Badge> : <Badge tone="neutral">Not linked</Badge>}
            >
              <dl>
                <Row label="Client code" value={primary.clientCode} />
                <Row label="Account holder" value={primary.holderName} />
                <Row label="PAN" value={primary.pan} />
                <Row label="SmartAPI app name" value={primary.appName} />
                <Row label="Redirect URL" value={primary.redirectUrl} />
                <Row label="Postback URL" value={primary.postbackUrl} />
              </dl>
            </Card>
          </div>

          {isAdmin && (
            <Card title="Edit the primary account's app details" description="Copy these from your app on smartapi.angelone.in.">
              <ApiProfileForm account={primary} />
            </Card>
          )}

          <Card title="Family accounts to map" description="Angel links these client codes to the primary account's static IP." padded={false}>
            {family.length === 0 ? (
              <p className="px-6 py-8 text-sm text-muted">No other Angel accounts yet.</p>
            ) : (
              <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-6 py-3">Client code</th>
                    <th className="px-6 py-3">Account holder</th>
                    <th className="px-6 py-3">Relationship</th>
                    <th className="px-6 py-3">PAN</th>
                    <th className="px-6 py-3">Office PC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {family.map((a) => (
                    <tr key={a.id}>
                      <td className="px-6 py-3 font-medium text-ink">{a.clientCode} <CopyValue value={a.clientCode} /></td>
                      <td className="px-6 py-3">{a.holderName}</td>
                      <td className="px-6 py-3 text-muted">{a.relationship || "–"}</td>
                      <td className="px-6 py-3 tabular-nums">{a.pan || <span className="text-muted">Not set</span>}</td>
                      <td className="px-6 py-3">{a.linkedOnOfficePc ? <Badge tone="success" dot>Linked</Badge> : <Badge tone="neutral">Waiting for Angel</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
