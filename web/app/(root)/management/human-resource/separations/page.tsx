"use client";

import * as React from "react";
import { format } from "date-fns";
import {
  IconFilter,
  IconLoader2,
  IconUserExclamation,
  IconUsers,
} from "@tabler/icons-react";
import { type ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { useAuth } from "@/components/providers/auth-provider";
import { DataTable } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { HrFilterCard } from "@/components/hr/hr-filter-card";
import Link from "next/link";
import { KitHeader, KitPage, StatCards } from "@/components/hr-kit/kit-ui";
import { HrTableCard } from "@/components/hr/hr-table-card";
import { StatusChangeSheet } from "@/components/hr/status-change-sheet";
import { ScopedCompanySelect } from "@/components/hr/scoped-company-select";
import { useCompanyFilterScope } from "@/hooks/use-company-filter-scope";
import { employeeService, type Employee } from "@/lib/services/employee";
import { separationService, type Separation } from "@/lib/services/separation";
import { getHttpErrorMessage } from "@/lib/api-response";
import {
  organogramService,
  type Department,
  type Designation,
  type Group,
  type Line,
  type Section,
} from "@/lib/services/organogram";

type EmployeeRow = Omit<Employee, "id"> & { id: string };
type OrganogramFilter = "All" | number;
type SeparationAction = "Resign" | "Close";

const statusTone: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
  Pending: "secondary",
  Approved: "default",
  Completed: "outline",
  Rejected: "destructive",
  Cancelled: "outline",
};

export default function SeparationsPage() {
  const { loading: authLoading } = useAuth();
  const { companies } = useCompanyFilterScope();
  const [selectedCompany, setSelectedCompany] = React.useState("");
  const [searchTerm, setSearchTerm] = React.useState("");
  const [employeeIdFilter, setEmployeeIdFilter] = React.useState("");
  const [deptFilter, setDeptFilter] = React.useState<OrganogramFilter>("All");
  const [sectionFilter, setSectionFilter] = React.useState<OrganogramFilter>("All");
  const [designationFilter, setDesignationFilter] = React.useState<OrganogramFilter>("All");
  const [lineFilter, setLineFilter] = React.useState<OrganogramFilter>("All");
  const [groupFilter, setGroupFilter] = React.useState<OrganogramFilter>("All");
  const [separationAction, setSeparationAction] = React.useState<SeparationAction>("Resign");

  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [sections, setSections] = React.useState<Section[]>([]);
  const [designations, setDesignations] = React.useState<Designation[]>([]);
  const [lines, setLines] = React.useState<Line[]>([]);
  const [groups, setGroups] = React.useState<Group[]>([]);

  const [employees, setEmployees] = React.useState<EmployeeRow[]>([]);
  const [selectedEmployees, setSelectedEmployees] = React.useState<EmployeeRow[]>([]);
  const [loadingEmployees, setLoadingEmployees] = React.useState(false);
  const [applying, setApplying] = React.useState(false);
  const [applyDialogOpen, setApplyDialogOpen] = React.useState(false);
  const [effectiveDate, setEffectiveDate] = React.useState<Date | undefined>(new Date());
  const [remarks, setRemarks] = React.useState("");

  const [separations, setSeparations] = React.useState<Separation[]>([]);
  const [loadingSeparations, setLoadingSeparations] = React.useState(false);
  const [actioningId, setActioningId] = React.useState<string | null>(null);

  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [selectedOne, setSelectedOne] = React.useState<EmployeeRow | null>(null);

  const selectedCompanyRow = React.useMemo(
    () => companies.find((c) => c.entityId === selectedCompany),
    [companies, selectedCompany],
  );

  const loadSeparations = React.useCallback(async () => {
    setLoadingSeparations(true);
    try {
      const page = await separationService.getSeparations({
        companyId: selectedCompanyRow?.entityId,
        pageSize: 100,
      });
      setSeparations(page.items);
    } catch (error) {
      toast.error(getHttpErrorMessage(error, "Failed to load separations"));
    } finally {
      setLoadingSeparations(false);
    }
  }, [selectedCompanyRow?.id]);

  React.useEffect(() => {
    void loadSeparations();
  }, [loadSeparations]);

  React.useEffect(() => {
    if (!selectedCompanyRow?.id) {
      setDepartments([]);
      return;
    }
    organogramService.getDepartments({ companyId: selectedCompanyRow.id }).then(setDepartments);
    organogramService.getGroups({ companyId: selectedCompanyRow.id }).then(setGroups);
    setDeptFilter("All");
    setSectionFilter("All");
    setDesignationFilter("All");
    setLineFilter("All");
    setGroupFilter("All");
  }, [selectedCompanyRow?.id]);

  React.useEffect(() => {
    if (deptFilter === "All") {
      setSections([]);
      return;
    }
    organogramService.getSections({ departmentId: deptFilter }).then(setSections);
    setSectionFilter("All");
  }, [deptFilter]);

  React.useEffect(() => {
    if (sectionFilter === "All") {
      setDesignations([]);
      setLines([]);
      return;
    }
    organogramService.getDesignations({ sectionId: sectionFilter }).then(setDesignations);
    organogramService.getLines({ sectionId: sectionFilter }).then(setLines);
    setDesignationFilter("All");
    setLineFilter("All");
  }, [sectionFilter]);

  const applyFilter = React.useCallback(async () => {
    if (!selectedCompanyRow?.id) {
      toast.error("Select a company");
      return;
    }
    const combined = [employeeIdFilter.trim(), searchTerm.trim()].filter(Boolean).join(" ").trim();
    setLoadingEmployees(true);
    try {
      const list = await employeeService.getEmployees({
        companyId: selectedCompanyRow.id,
        searchTerm: combined || undefined,
        status: "Active",
        departmentId: deptFilter === "All" ? undefined : deptFilter,
        sectionId: sectionFilter === "All" ? undefined : sectionFilter,
        designationId: designationFilter === "All" ? undefined : designationFilter,
      });
      let rows = list
        .filter((e) => e.entityId)
        .map((e) => ({ ...e, id: e.entityId! }));
      if (lineFilter !== "All") rows = rows.filter((e) => e.lineId === lineFilter);
      if (groupFilter !== "All") rows = rows.filter((e) => e.groupId === groupFilter);
      if (employeeIdFilter.trim()) {
        const needle = employeeIdFilter.trim().toLowerCase();
        rows = rows.filter(
          (e) =>
            e.employeeId.toLowerCase().includes(needle) ||
            String(e.punchNumber ?? "").includes(needle),
        );
      }
      setEmployees(rows);
    } catch {
      toast.error("Failed to load employees");
    } finally {
      setLoadingEmployees(false);
    }
  }, [
    deptFilter,
    designationFilter,
    employeeIdFilter,
    groupFilter,
    lineFilter,
    searchTerm,
    sectionFilter,
    selectedCompanyRow?.id,
  ]);

  React.useEffect(() => {
    if (!selectedCompany || authLoading) return;
    void applyFilter();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- company change only
  }, [selectedCompany, authLoading]);

  const bulkApply = async () => {
    if (!effectiveDate) {
      toast.error("Effective date is required");
      return;
    }
    if (selectedEmployees.length === 0) {
      toast.error("Select at least one employee");
      return;
    }
    const type = separationAction === "Resign" ? "Resign" : "Terminated";
    setApplying(true);
    let ok = 0;
    let fail = 0;
    let firstError: unknown;
    const dateStr = format(effectiveDate, "yyyy-MM-dd");
    for (const emp of selectedEmployees) {
      if (!emp.entityId) continue;
      try {
        await separationService.createSeparation({
          employeeId: emp.entityId,
          lastWorkingDate: dateStr,
          type,
          reason: remarks || `${type} recorded from the Separation page`,
          companyId: selectedCompanyRow?.entityId,
        });
        ok++;
      } catch (error) {
        fail++;
        firstError ??= error;
      }
    }
    setApplying(false);
    setApplyDialogOpen(false);
    if (ok > 0) toast.success(`Recorded ${ok} separation request(s) as Pending`);
    if (fail > 0) {
      toast.warning(
        `${fail} request(s) failed: ${getHttpErrorMessage(firstError, "unknown error")}`,
      );
    }
    setRemarks("");
    await Promise.all([loadSeparations(), applyFilter()]);
  };

  const runSeparationAction = async (
    row: Separation,
    action: () => Promise<unknown>,
    successMessage: string,
  ) => {
    setActioningId(row.id);
    try {
      await action();
      toast.success(successMessage);
      await Promise.all([loadSeparations(), applyFilter()]);
    } catch (error) {
      toast.error(getHttpErrorMessage(error, "Action failed"));
    } finally {
      setActioningId(null);
    }
  };

  const columns: ColumnDef<EmployeeRow>[] = [
    {
      id: "sl",
      header: "SL",
      cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.index + 1}</span>,
    },
    { accessorKey: "employeeId", header: "Employee ID" },
    { accessorKey: "fullNameEn", header: "Name" },
    { accessorKey: "departmentName", header: "Department" },
    { accessorKey: "designationName", header: "Designation" },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <Badge variant="outline">{row.original.status}</Badge>,
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setSelectedOne(row.original);
            setSheetOpen(true);
          }}
        >
          Change
        </Button>
      ),
    },
  ];

  const separationColumns: ColumnDef<Separation>[] = [
    { accessorKey: "employeeCode", header: "Employee ID" },
    { accessorKey: "employeeName", header: "Name" },
    {
      accessorKey: "departmentName",
      header: "Department",
      cell: ({ row }) => row.original.departmentName || "—",
    },
    {
      accessorKey: "designationName",
      header: "Designation",
      cell: ({ row }) => row.original.designationName || "—",
    },
    {
      accessorKey: "lastWorkingDate",
      header: "Last working day",
      cell: ({ row }) =>
        row.original.lastWorkingDate
          ? format(new Date(row.original.lastWorkingDate), "dd MMM yyyy")
          : "—",
    },
    { accessorKey: "type", header: "Type" },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={statusTone[row.original.status] ?? "outline"}>
          {row.original.status}
          {row.original.isSettled ? " · settled" : ""}
        </Badge>
      ),
    },
    {
      id: "reason",
      header: "Reason / remark",
      cell: ({ row }) => (
        <span className="line-clamp-2 text-xs text-muted-foreground">
          {row.original.adminRemark || row.original.reason || "—"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const s = row.original;
        const busy = actioningId === s.id;
        return (
          <div className="flex flex-wrap justify-end gap-1">
            {s.status === "Pending" && (
              <>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void runSeparationAction(
                      s,
                      () => separationService.updateStatus(s.id, "Approved"),
                      "Separation approved; employee status updated",
                    )
                  }
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void runSeparationAction(
                      s,
                      () => separationService.updateStatus(s.id, "Rejected"),
                      "Separation rejected",
                    )
                  }
                >
                  Reject
                </Button>
              </>
            )}
            {s.status === "Approved" && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void runSeparationAction(
                    s,
                    () => separationService.updateStatus(s.id, "Completed", "Final settlement completed", true),
                    "Separation completed and marked settled",
                  )
                }
              >
                Complete
              </Button>
            )}
            {(s.status === "Pending" || s.status === "Rejected" || s.status === "Cancelled") && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void runSeparationAction(s, () => separationService.deleteSeparation(s.id), "Separation deleted")
                }
              >
                Delete
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const pendingCount = separations.filter((s) => s.status === "Pending").length;
  const approvedCount = separations.filter((s) => s.status === "Approved").length;
  const applyButtonLabel =
    separationAction === "Resign" ? "Record Resign" : "Record Close";

  return (
    <KitPage>
      <KitHeader
        icon={IconUserExclamation}
        title="Separation"
        description="Record resignations and closures, then approve, complete or reject them. Approving updates the employee status."
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href="/management/hr-letters/resignation-letter">Resignation letter</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/management/hr-letters/left-letter">Left letters</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/management/payroll/final-settlement-report">Final settlement</Link>
            </Button>
          </>
        }
      />

      <HrFilterCard
        recordCount={employees.length}
        isLoading={loadingEmployees}
        onApply={() => void applyFilter()}
        applyLabel="Apply filter"
      >
        <div className="contents sm:col-span-2 lg:col-span-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 col-span-full w-full">
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold uppercase text-muted-foreground">Company</Label>
              <ScopedCompanySelect
                value={selectedCompany}
                onChange={(entityId) => setSelectedCompany(entityId)}
                className="h-10"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold uppercase text-muted-foreground">Search</Label>
              <Input
                className="h-10"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Name or keyword"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold uppercase text-muted-foreground">Employee ID</Label>
              <Input
                className="h-10 font-mono"
                value={employeeIdFilter}
                onChange={(e) => setEmployeeIdFilter(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold uppercase text-muted-foreground">Action</Label>
              <NativeSelect
                value={separationAction}
                onChange={(e) => setSeparationAction(e.target.value as SeparationAction)}
                className="h-10"
              >
                <option value="Resign">Resign</option>
                <option value="Close">Close (Terminated)</option>
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold uppercase text-muted-foreground">Department</Label>
              <NativeSelect
                value={deptFilter.toString()}
                onChange={(e) =>
                  setDeptFilter(e.target.value === "All" ? "All" : parseInt(e.target.value, 10))
                }
                className="h-10"
                disabled={!selectedCompany}
              >
                <option value="All">All</option>
                {departments.map((d) => (
                  <option key={d.entityId} value={d.id}>
                    {d.nameEn}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold uppercase text-muted-foreground">Section</Label>
              <NativeSelect
                value={sectionFilter.toString()}
                onChange={(e) =>
                  setSectionFilter(e.target.value === "All" ? "All" : parseInt(e.target.value, 10))
                }
                className="h-10"
                disabled={deptFilter === "All"}
              >
                <option value="All">All</option>
                {sections.map((s) => (
                  <option key={s.entityId} value={s.id}>
                    {s.nameEn}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold uppercase text-muted-foreground">Designation</Label>
              <NativeSelect
                value={designationFilter.toString()}
                onChange={(e) =>
                  setDesignationFilter(e.target.value === "All" ? "All" : parseInt(e.target.value, 10))
                }
                className="h-10"
                disabled={sectionFilter === "All"}
              >
                <option value="All">All</option>
                {designations.map((d) => (
                  <option key={d.entityId} value={d.id}>
                    {d.nameEn}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold uppercase text-muted-foreground">Line</Label>
              <NativeSelect
                value={lineFilter.toString()}
                onChange={(e) =>
                  setLineFilter(e.target.value === "All" ? "All" : parseInt(e.target.value, 10))
                }
                className="h-10"
                disabled={sectionFilter === "All"}
              >
                <option value="All">All</option>
                {lines.map((l) => (
                  <option key={l.entityId} value={l.id}>
                    {l.nameEn}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold uppercase text-muted-foreground">Group</Label>
              <NativeSelect
                value={groupFilter.toString()}
                onChange={(e) =>
                  setGroupFilter(e.target.value === "All" ? "All" : parseInt(e.target.value, 10))
                }
                className="h-10"
              >
                <option value="All">All</option>
                {groups.map((g) => (
                  <option key={g.entityId} value={g.id}>
                    {g.nameEn}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
        </div>
        <div className="col-span-full flex flex-wrap gap-3 border-t pt-4 mt-2">
          <Button
            className="gap-2"
            disabled={selectedEmployees.length === 0 || applying}
            onClick={() => setApplyDialogOpen(true)}
          >
            <IconUsers className="size-4" />
            {applyButtonLabel}
            {selectedEmployees.length > 0 && (
              <Badge variant="secondary">{selectedEmployees.length}</Badge>
            )}
          </Button>
        </div>
      </HrFilterCard>

      <StatCards
        className="lg:grid-cols-5"
        loading={loadingEmployees}
        items={[
          { key: "loaded", label: "Employees in filter", value: employees.length },
          { key: "selected", label: "Selected", value: selectedEmployees.length, tone: "blue" },
          { key: "pending", label: "Pending separations", value: pendingCount, tone: "amber" },
          { key: "approved", label: "Approved separations", value: approvedCount, tone: "green" },
          {
            key: "action",
            label: "Action",
            value: separationAction === "Resign" ? "Resign" : "Close",
            tone: separationAction === "Resign" ? "amber" : "red",
            hint: "Recorded as Pending until approved",
          },
        ]}
      />

      <HrTableCard>
        <DataTable
          data={employees}
          columns={columns}
          enableSelection
          getRowId={(row) => row.id}
          onSelectionChange={(rows) => setSelectedEmployees(rows as EmployeeRow[])}
          isLoading={loadingEmployees}
          showTabs={false}
          showActions={false}
          searchKey="fullNameEn"
        />
      </HrTableCard>

      <div className="mt-6">
        <KitHeader
          icon={IconFilter}
          title="Separation records"
          description="Real separation requests stored in the HR database. Approving applies the employee status change."
        />
        <HrTableCard>
          <DataTable
            data={separations}
            columns={separationColumns}
            getRowId={(row) => row.id}
            isLoading={loadingSeparations}
            showTabs={false}
            showActions={false}
          />
        </HrTableCard>
      </div>

      <Dialog open={applyDialogOpen} onOpenChange={setApplyDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{applyButtonLabel}</DialogTitle>
            <DialogDescription>
              Record a {separationAction === "Resign" ? "resignation" : "termination"} for{" "}
              {selectedEmployees.length} selected employee(s). The request is saved as Pending and
              only changes the employee status once approved.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Last working date</Label>
              <DatePicker date={effectiveDate} setDate={setEffectiveDate} />
            </div>
            <div className="space-y-1.5">
              <Label>Remarks / reason</Label>
              <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} rows={3} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApplyDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={bulkApply} disabled={applying}>
              {applying ? <IconLoader2 className="size-4 animate-spin" /> : null}
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {selectedOne?.entityId && (
        <StatusChangeSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          employeeId={selectedOne.entityId}
          employeeName={selectedOne.fullNameEn}
          companyId={selectedCompanyRow?.id}
          onSuccess={() => {
            void applyFilter();
            void loadSeparations();
          }}
        />
      )}
    </KitPage>
  );
}
