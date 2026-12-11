"use client";

import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { ConfidenceBadge, SeverityBadge } from "./badges";
import type { ComplianceFinding } from "@/lib/services/compliance";

type Row = ComplianceFinding & { id: string };

export function FindingsTable({
  findings,
  emptyMessage = "No compliance warnings for this period.",
  pageSize = 10,
}: {
  findings: ComplianceFinding[];
  emptyMessage?: string;
  pageSize?: number;
}) {
  const rows = React.useMemo<Row[]>(
    () =>
      findings.map((finding, index) => ({
        ...finding,
        id: `${finding.ruleSetCode}-${finding.ruleCode}-${finding.employeeId ?? "company"}-${finding.from ?? "na"}-${index}`,
      })),
    [findings],
  );

  const columns = React.useMemo<ColumnDef<Row>[]>(
    () => [
      {
        accessorKey: "severity",
        header: "Severity",
        cell: ({ row }) => <SeverityBadge severity={row.original.severity} />,
      },
      {
        accessorKey: "confidence",
        header: "Confidence",
        cell: ({ row }) => <ConfidenceBadge confidence={row.original.confidence} />,
      },
      {
        id: "standard",
        header: "Standard",
        accessorFn: (row) => `${row.ruleSetCode} ${row.ruleName}`,
        cell: ({ row }) => (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold">
              {row.original.ruleSetCode} v{row.original.versionNo}
            </span>
            <Badge variant="outline" className="w-fit text-[10px]">
              {row.original.category}
            </Badge>
          </div>
        ),
      },
      {
        id: "rule",
        header: "Rule",
        accessorFn: (row) => `${row.ruleCode} ${row.ruleName}`,
        cell: ({ row }) => (
          <div className="flex max-w-[280px] flex-col gap-0.5">
            <span className="text-xs font-semibold">{row.original.ruleCode}</span>
            <span className="text-xs">{row.original.ruleName}</span>
            {row.original.citation ? (
              <span className="text-[10px] text-muted-foreground">{row.original.citation}</span>
            ) : null}
            {row.original.ruleVerification !== "Verified" ? (
              <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                Rule not verified
              </span>
            ) : null}
          </div>
        ),
      },
      {
        id: "employee",
        header: "Employee",
        accessorFn: (row) => `${row.employeeCode ?? ""} ${row.employeeName ?? ""}`,
        cell: ({ row }) =>
          row.original.employeeCode ? (
            <div className="flex flex-col">
              <span className="text-xs font-medium">{row.original.employeeName ?? "—"}</span>
              <span className="text-[10px] text-muted-foreground">{row.original.employeeCode}</span>
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">Company / all employees</span>
          ),
      },
      {
        id: "period",
        header: "Period",
        accessorFn: (row) => `${row.from ?? ""} ${row.to ?? ""}`,
        cell: ({ row }) => (
          <span className="text-xs tabular-nums">
            {row.original.from ?? "—"}
            {row.original.to && row.original.to !== row.original.from ? ` → ${row.original.to}` : ""}
          </span>
        ),
      },
      {
        id: "values",
        header: "Observed / limit",
        accessorFn: (row) => `${row.observed ?? ""} ${row.threshold ?? ""}`,
        cell: ({ row }) => (
          <span className="text-xs tabular-nums">
            {row.original.observed ?? "—"}
            {row.original.threshold != null ? ` / ${row.original.threshold}` : ""}
            {row.original.unit ? ` ${row.original.unit}` : ""}
          </span>
        ),
      },
      {
        accessorKey: "message",
        header: "Warning",
        cell: ({ row }) => (
          <div className="flex max-w-[360px] flex-col gap-1">
            <span className="text-xs">{row.original.message}</span>
            {row.original.evidence ? (
              <span className="text-[10px] text-muted-foreground">{row.original.evidence}</span>
            ) : null}
          </div>
        ),
      },
    ],
    [],
  );

  if (findings.length === 0) {
    return (
      <div className="rounded-md border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
        {emptyMessage}
      </div>
    );
  }

  return (
    <DataTable
      data={rows}
      columns={columns}
      showTabs={false}
      showActions={false}
      showColumnCustomizer={false}
      pageSize={pageSize}
    />
  );
}
