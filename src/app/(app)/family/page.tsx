import type { Metadata } from "next";

import {
  Badge,
  Button,
  Card,
  DataTable,
  MetricCard,
  PageHeader,
  type BadgeTone,
  type DataTableColumn,
} from "@/components/ui";
import { Icon } from "@/components/icons";
import Link from "next/link";

import { ROUTES } from "@/config/routes";
import { formatCompactINR } from "@/lib/format";
import { listLegalEntities } from "@/server/data/family";
import { listMemberSummaries, type MemberSummary } from "@/server/data/memberView";
import type { EntityType, LegalEntity, MemberStatus } from "@/types/family";

export const metadata: Metadata = { title: "Family Members" };

const memberStatusTone: Record<MemberStatus, BadgeTone> = {
  active: "success",
  onboarding: "warning",
  inactive: "neutral",
};

const memberStatusLabel: Record<MemberStatus, string> = {
  active: "Active",
  onboarding: "Onboarding",
  inactive: "Inactive",
};

const entityTypeLabel: Record<EntityType, string> = {
  individual: "Individual",
  huf: "HUF",
  private_limited: "Private Limited",
  llp: "LLP",
  partnership: "Partnership",
  trust: "Trust",
};

function toTitleCase(value: string): string {
  return value
    .split(/[\s_]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

const entityColumns: DataTableColumn<LegalEntity>[] = [
  {
    key: "name",
    header: "Entity",
    render: (_v, row) => (
      <span className="font-medium text-ink">{row.name}</span>
    ),
  },
  {
    key: "type",
    header: "Type",
    render: (_v, row) => (
      <Badge tone="brand">{entityTypeLabel[row.type]}</Badge>
    ),
  },
  {
    key: "pan",
    header: "PAN",
    render: (_v, row) => (
      <span className="tabular-nums text-muted">{row.pan}</span>
    ),
  },
  {
    key: "jurisdiction",
    header: "Jurisdiction",
    render: (_v, row) => <span className="text-muted">{row.jurisdiction}</span>,
  },
];

function initials(name: string): string {
  return name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
}

/** Status the family sees: Active once an Angel account is linked and synced. */
function statusOf(m: MemberSummary): MemberStatus {
  return m.live ? "active" : m.status;
}

function MemberCard({ m }: { m: MemberSummary }) {
  const status = statusOf(m);
  return (
    <Link
      href={`${ROUTES.family}/${m.id}`}
      prefetch={false}
      className="group block min-w-0 rounded-xl3 bg-card p-5 shadow-card transition hover:shadow-float sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-blue/10 text-[15px] font-semibold text-brand-blue">
          {initials(m.name)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-semibold text-ink group-hover:text-brand-blue">{m.name}</span>
          <span className="block truncate text-xs text-muted">
            {m.relationship === "huf" ? "HUF" : toTitleCase(m.relationship)}
            {m.pan ? ` · PAN ${m.pan}` : " · PAN not linked"}
          </span>
        </span>
        <Badge tone={memberStatusTone[status]} dot>
          {memberStatusLabel[status]}
        </Badge>
      </div>
      <div className="mt-5 flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted">Value</p>
          <p className="text-[26px] font-semibold leading-8 tracking-[-0.02em] tabular-nums text-ink">{formatCompactINR(m.value)}</p>
        </div>
        {m.dayChange !== 0 && (
          <span className={`text-[13px] font-semibold tabular-nums ${m.dayChange > 0 ? "text-up" : "text-down"}`}>
            Today {m.dayChange > 0 ? "+" : ""}{formatCompactINR(m.dayChange)}
          </span>
        )}
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-2 [&>div]:min-w-0 border-t border-line pt-4 text-[13px]">
        <div>
          <dt className="text-xs text-muted">Angel accounts</dt>
          <dd className="truncate font-semibold tabular-nums text-ink">{m.accounts.length ? m.accounts.map((a) => a.clientCode).join(", ") : "None"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Cash</dt>
          <dd className="font-semibold tabular-nums text-ink">{formatCompactINR(m.cash)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Insurance</dt>
          <dd className="font-semibold tabular-nums text-ink">{m.policyCount ? formatCompactINR(m.insuranceCover) : "None"}</dd>
        </div>
      </dl>
    </Link>
  );
}

export default async function FamilyPage() {
  const [familyMembers, legalEntities] = await Promise.all([listMemberSummaries(), listLegalEntities()]);
  const combinedNetWorth = familyMembers.reduce((sum, member) => sum + member.value, 0);
  const activePans = new Set(familyMembers.map((member) => member.pan).filter(Boolean)).size;
  const onboardingCount = familyMembers.filter((member) => statusOf(member) === "onboarding").length;
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="V J Desai Family · Wealth"
        title="Family Members"
        description="Every member with their Angel accounts, value, cash and insurance. Open a member to see their holdings, orders, policies and documents."
        actions={
          <Button
            variant="outline"
            size="md"
            href={`${ROUTES.family}/export`}
            download
            leftIcon={<Icon name="download" size={16} />}
          >
            Export
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5">
        <MetricCard
          label="Family Members"
          value={String(familyMembers.length)}
          sublabel="Registered in governance"
          icon={<Icon name="family" size={18} />}
        />
        <MetricCard
          label="Legal Entities"
          value={String(legalEntities.length)}
          sublabel="Linked structures"
          icon={<Icon name="shield" size={18} />}
        />
        <MetricCard
          label="Combined Net Worth"
          value={formatCompactINR(combinedNetWorth)}
          sublabel="Holdings at last price plus Angel cash"
          tone="positive"
        />
        <MetricCard
          label="Active PANs"
          value={String(activePans)}
          sublabel="Distinct tax identities"
        />
        <MetricCard
          label="Onboarding"
          value={String(onboardingCount)}
          sublabel="Pending activation"
          tone={onboardingCount > 0 ? "warning" : "default"}
        />
      </div>

      <section aria-label="Members">
        {familyMembers.length === 0 ? (
          <Card>
            <p className="py-6 text-sm text-muted">No family members yet. Add them in Master Data.</p>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {familyMembers.map((m) => (
              <MemberCard key={m.id} m={m} />
            ))}
          </div>
        )}
      </section>

      <Card
        title="Legal Entities"
        description="Structures owned or controlled by the family, with tax and jurisdiction registration."
        padded={false}
      >
        <DataTable columns={entityColumns} rows={legalEntities} emptyMessage="No legal entities yet." />
      </Card>
    </div>
  );
}
