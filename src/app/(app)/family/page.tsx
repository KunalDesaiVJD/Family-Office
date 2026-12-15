import type { Metadata } from "next";

import {
  Badge,
  Button,
  Card,
  DataTable,
  PageHeader,
  type DataTableColumn,
} from "@/components/ui";
import { Icon } from "@/components/icons";
import { FamilyExplorer } from "@/components/family/FamilyExplorer";
import { parseScope } from "@/lib/family/scope";

import { ROUTES } from "@/config/routes";
import { listLegalEntities } from "@/server/data/family";
import { getFamilyExplorer } from "@/server/data/familyHoldings";
import type { EntityType, LegalEntity } from "@/types/family";

export const metadata: Metadata = { title: "Family Members" };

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

export default async function FamilyPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const [{ v }, explorer, legalEntities] = await Promise.all([searchParams, getFamilyExplorer(), listLegalEntities()]);
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="V J Desai Family · Wealth"
        title="Family Members"
        description="The whole family, each member and each Angel account in one list. Pick one to see its holdings, long-term and short-term quantity, and to buy or sell in those accounts only."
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

      {explorer.members.length === 0 ? (
        <Card>
          <p className="py-6 text-sm text-muted">No family members yet. Add them in Master Data.</p>
        </Card>
      ) : (
        <FamilyExplorer data={explorer} initialScope={parseScope(v, explorer.members)} />
      )}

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
