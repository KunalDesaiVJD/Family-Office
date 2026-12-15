import type { Metadata } from "next";
import {
  PageHeader,
  MetricCard,
  Card,
  Badge,
  Button,
  DataTable,
  EmptyState,
  type DataTableColumn,
  type BadgeTone,
} from "@/components/ui";
import { Icon } from "@/components/icons";
import { formatNumber, formatDate } from "@/lib/format";
import { documentCategoryLabel } from "@/lib/status";
import { countVaultDocuments, listVaultDocuments } from "@/server/data/documents";
import { listFamilyMembers } from "@/server/data/family";
import { DocumentUpload } from "@/components/documents/DocumentUpload";
import type { VaultDocument } from "@/types/document";

export const metadata: Metadata = { title: "Document Vault" };

const STATUS_TONES: Record<VaultDocument["status"], BadgeTone> = {
  verified: "success",
  pending: "warning",
  expiring: "danger",
};

const STATUS_LABELS: Record<VaultDocument["status"], string> = {
  verified: "Verified",
  pending: "Pending",
  expiring: "Expiring",
};

const columns: DataTableColumn<VaultDocument>[] = [
  {
    key: "name",
    header: "Document",
    render: (_v, row) => (
      row.hasFile ? (
        <a href={`/document-vault/file/${row.id}`} target="_blank" rel="noopener" className="font-medium text-ink underline-offset-4 hover:text-brand-blue hover:underline">
          {row.name}
        </a>
      ) : (
        <span className="font-medium text-ink">{row.name}</span>
      )
    ),
  },
  {
    key: "category",
    header: "Category",
    render: (_v, row) => (
      <Badge tone="neutral">{documentCategoryLabel[row.category]}</Badge>
    ),
  },
  {
    key: "owner",
    header: "Owner",
    render: (_v, row) => <span className="text-muted">{row.owner}</span>,
  },
  {
    key: "sizeKb",
    header: "Size",
    align: "right",
    render: (_v, row) => (
      <span className="tabular-nums text-muted">
        {formatNumber(row.sizeKb)} KB
      </span>
    ),
  },
  {
    key: "uploadedAt",
    header: "Uploaded",
    render: (_v, row) => (
      <span className="tabular-nums text-muted">
        {formatDate(row.uploadedAt)}
      </span>
    ),
  },
  {
    key: "status",
    header: "Status",
    render: (_v, row) => (
      <Badge tone={STATUS_TONES[row.status]} dot>
        {STATUS_LABELS[row.status]}
      </Badge>
    ),
  },
  {
    key: "id",
    header: "",
    render: (_v, row) =>
      row.hasFile ? (
        <a href={`/document-vault/file/${row.id}?download=1`} className="text-xs font-medium text-brand-blue hover:underline">
          Download
        </a>
      ) : null,
  },
];

export default async function DocumentVaultPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const [vaultDocuments, TOTAL_DOCUMENTS, family] = await Promise.all([listVaultDocuments(), countVaultDocuments(), listFamilyMembers()]);
  const members = family.map((m) => m.name);
  const needle = q?.trim().toLowerCase() ?? "";

  const documents = [...vaultDocuments].filter((d) => !needle || d.name.toLowerCase().includes(needle) || d.owner.toLowerCase().includes(needle)).sort((a, b) =>
    b.uploadedAt.localeCompare(a.uploadedAt),
  );

  const categoryCount = new Set(documents.map((d) => d.category)).size;
  const verifiedCount = documents.filter((d) => d.status === "verified").length;
  const actionNeededCount = documents.filter(
    (d) => d.status === "expiring" || d.status === "pending",
  ).length;
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Operations"
        title="Document Vault"
        description="Policies, tax papers, statements and notes for every member, stored encrypted on the office PC. Click a document to open it."
        actions={<DocumentUpload members={members} />}
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5">
        <MetricCard
          label="Total Documents"
          value={formatNumber(TOTAL_DOCUMENTS)}
          sublabel={`${documents.length} shown`}
          icon={<Icon name="documents" size={18} />}
        />
        <MetricCard
          label="Categories"
          value={String(categoryCount)}
          sublabel="Distinct classifications"
        />
        <MetricCard
          label="Verified"
          value={String(verifiedCount)}
          sublabel="Integrity confirmed"
          tone="positive"
        />
        <MetricCard
          label="Action Needed"
          value={String(actionNeededCount)}
          sublabel="Pending or expiring"
          tone="warning"
        />
        <MetricCard label="Storage used" value={`${(vaultDocuments.reduce((t, d) => t + d.sizeKb, 0) / 1024).toFixed(1)} MB`} sublabel="On the office PC" />
      </div>

      <Card
        title={needle ? `Documents matching "${q}"` : "Recent Documents"}
        description={needle ? `${documents.length} found` : "Latest uploads with category, owner and verification standing across the vault."}
        padded={false}
      >
        <DataTable columns={columns} rows={documents} emptyMessage="No documents uploaded yet." />
      </Card>

    </div>
  );
}
