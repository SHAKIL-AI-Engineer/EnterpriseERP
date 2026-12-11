"use client";

import * as React from "react";
import {
  IconAlertTriangle,
  IconChecklist,
  IconDownload,
  IconLoader2,
  IconRefresh,
  IconShieldExclamation,
  IconUsers,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ComplianceShell } from "@/components/compliance/compliance-shell";
import { ConfidenceNote, SeverityBadge } from "@/components/compliance/badges";
import { FindingsTable } from "@/components/compliance/findings-table";
import { getHttpErrorMessage } from "@/lib/api-response";
import {
  complianceService,
  type PreAuditDashboard,
  type RuleSet,
  type Severity,
} from "@/lib/services/compliance";

const severities: Severity[] = ["Critical", "High", "Medium", "Low"];

function iso(date: Date): string {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, "0");
  const d = `${date.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function monthStart(): string {
  const now = new Date();
  return iso(new Date(now.getFullYear(), now.getMonth(), 1));
}

function Kpi({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>
        </div>
        <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-5" />
        </div>
      </CardContent>
    </Card>
  );
}

export default function PreAuditPage() {
  const [from, setFrom] = React.useState(monthStart());
  const [to, setTo] = React.useState(iso(new Date()));
  const [location, setLocation] = React.useState("");
  const [standard, setStandard] = React.useState("");
  const [locations, setLocations] = React.useState<string[]>([]);
  const [ruleSets, setRuleSets] = React.useState<RuleSet[]>([]);
  const [dashboard, setDashboard] = React.useState<PreAuditDashboard | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");

  const load = React.useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await complianceService.dashboard({
        from,
        to,
        workLocation: location || undefined,
        standard: standard || undefined,
      });
      setDashboard(data);
    } catch (err) {
      setDashboard(null);
      setError(getHttpErrorMessage(err, "Could not load the pre-audit dashboard."));
    } finally {
      setLoading(false);
    }
  }, [from, to, location, standard]);

  React.useEffect(() => {
    let cancelled = false;
    Promise.all([
      complianceService.workLocations().catch(() => [] as string[]),
      complianceService.ruleSets().catch(() => [] as RuleSet[]),
    ]).then(([workLocations, sets]) => {
      if (cancelled) return;
      setLocations(workLocations);
      setRuleSets(sets);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const exportFindings = async (format: "pdf" | "excel") => {
    try {
      await complianceService.exportReport("findings", format, {
        from,
        to,
        workLocation: location || undefined,
        standard: standard || undefined,
      });
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Export failed."));
    }
  };

  const findings = dashboard?.findings ?? [];

  return (
    <ComplianceShell
      title="Pre-audit dashboard"
      subtitle="Internal preparation view for HR, Admin and Compliance. It reads the same original attendance, overtime, payroll and leave rows as the auditor view and the internal reports."
      actions={
        <>
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            {loading ? <IconLoader2 className="size-4 animate-spin" /> : <IconRefresh className="size-4" />}
            {loading ? "Loading" : "Refresh"}
          </Button>
          <Button variant="outline" onClick={() => void exportFindings("pdf")} disabled={loading}>
            <IconDownload className="size-4" /> PDF
          </Button>
          <Button variant="outline" onClick={() => void exportFindings("excel")} disabled={loading}>
            <IconDownload className="size-4" /> Excel
          </Button>
        </>
      }
    >
      <div className="px-6">
        <Card>
          <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <Label htmlFor="preaudit-from">From</Label>
              <Input id="preaudit-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="preaudit-to">To</Label>
              <Input id="preaudit-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="preaudit-location">Factory / work location</Label>
              <NativeSelect
                id="preaudit-location"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
              >
                <option value="">All locations</option>
                {locations.map((workLocation) => (
                  <option key={workLocation} value={workLocation}>
                    {workLocation}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="preaudit-standard">Standard</Label>
              <NativeSelect
                id="preaudit-standard"
                value={standard}
                onChange={(event) => setStandard(event.target.value)}
              >
                <option value="">All enabled standards</option>
                {ruleSets.map((set) => (
                  <option key={set.code} value={set.code}>
                    {set.code} · {set.category}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex items-end">
              <Button className="w-full" onClick={() => void load()} disabled={loading}>
                Apply filters
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {error ? (
        <div className="px-6">
          <Alert variant="destructive">
            <IconAlertTriangle className="size-4" />
            <AlertTitle>Dashboard unavailable</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      {dashboard ? (
        <>
          {!dashboard.hasPublishedRules ? (
            <div className="px-6">
              <Alert>
                <IconShieldExclamation className="size-4" />
                <AlertTitle>No published rule version applies to this period</AlertTitle>
                <AlertDescription>
                  Compliance checks only run on published, verified rule versions. Nothing below is a confirmed
                  violation. Open <span className="font-medium">Rule sets</span> to verify and publish a version.
                </AlertDescription>
              </Alert>
            </div>
          ) : null}

          {dashboard.warnings.length > 0 ? (
            <div className="px-6">
              <Alert>
                <IconAlertTriangle className="size-4" />
                <AlertTitle>Evaluation notes</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc space-y-1 pl-4">
                    {dashboard.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            </div>
          ) : null}

          <div className="grid gap-4 px-6 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              label="Employees in scope"
              value={dashboard.employeesInScope}
              hint="Original HR records"
              icon={IconUsers}
            />
            <Kpi
              label="Days evaluated"
              value={dashboard.daysEvaluated}
              hint={`${dashboard.header.periodFrom} → ${dashboard.header.periodTo}`}
              icon={IconChecklist}
            />
            <Kpi
              label="Days missing a punch"
              value={dashboard.incompleteDays}
              hint="Not counted as confirmed hours"
              icon={IconAlertTriangle}
            />
            <Kpi
              label="Warnings"
              value={dashboard.findings.length}
              hint="Confirmed + indicative + insufficient data"
              icon={IconShieldExclamation}
            />
          </div>

          <div className="grid gap-4 px-6 md:grid-cols-2 xl:grid-cols-4">
            {severities.map((severity) => {
              const counts = dashboard.bySeverity.find((item) => item.severity === severity);
              return (
                <Card key={severity}>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-semibold">
                      <SeverityBadge severity={severity} />
                    </CardTitle>
                    <span className="text-xs text-muted-foreground">warnings</span>
                  </CardHeader>
                  <CardContent className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <div className="text-lg font-bold tabular-nums text-destructive">
                        {counts?.confirmed ?? 0}
                      </div>
                      <div className="text-[10px] text-muted-foreground">Confirmed</div>
                    </div>
                    <div>
                      <div className="text-lg font-bold tabular-nums text-amber-600 dark:text-amber-400">
                        {counts?.indicative ?? 0}
                      </div>
                      <div className="text-[10px] text-muted-foreground">Indicative</div>
                    </div>
                    <div>
                      <div className="text-lg font-bold tabular-nums text-muted-foreground">
                        {counts?.insufficientData ?? 0}
                      </div>
                      <div className="text-[10px] text-muted-foreground">No data</div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="px-6">
            <ConfidenceNote />
          </div>

          <div className="px-6">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Warnings by rule</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Standard</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Rule</TableHead>
                      <TableHead>Severity</TableHead>
                      <TableHead className="text-right">Confirmed</TableHead>
                      <TableHead className="text-right">Indicative</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dashboard.byRule.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                          No rule produced a warning for this period.
                        </TableCell>
                      </TableRow>
                    ) : (
                      dashboard.byRule.map((row, index) => (
                        <TableRow key={`${row.ruleSetCode}-${row.ruleCode}-${index}`}>
                          <TableCell className="text-xs font-semibold">{row.ruleSetCode}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[10px]">
                              {row.category}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="font-medium">{row.ruleCode}</div>
                            <div className="text-muted-foreground">{row.ruleName}</div>
                          </TableCell>
                          <TableCell>
                            <SeverityBadge severity={row.severity} />
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.confirmed}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.indicative}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 px-6 xl:grid-cols-2">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Employees with most warnings</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead className="text-right">Critical</TableHead>
                      <TableHead className="text-right">High</TableHead>
                      <TableHead className="text-right">Medium</TableHead>
                      <TableHead className="text-right">Low</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dashboard.topEmployees.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                          No employee-level warnings.
                        </TableCell>
                      </TableRow>
                    ) : (
                      dashboard.topEmployees.map((row) => (
                        <TableRow key={row.employee.employeeId}>
                          <TableCell className="text-xs">
                            <div className="font-medium">{row.employee.name}</div>
                            <div className="text-muted-foreground">
                              {row.employee.employeeCode} · {row.employee.workLocation ?? "—"}
                            </div>
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.critical}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.high}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.medium}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.low}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Rule coverage</CardTitle>
              </CardHeader>
              <CardContent className="max-h-[360px] overflow-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Rule</TableHead>
                      <TableHead className="text-right">Evaluated</TableHead>
                      <TableHead className="text-right">Skipped</TableHead>
                      <TableHead>Skipped because</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dashboard.coverage.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                          No published rules to evaluate.
                        </TableCell>
                      </TableRow>
                    ) : (
                      dashboard.coverage.map((row, index) => (
                        <TableRow key={`${row.ruleSetCode}-${row.ruleCode}-${index}`}>
                          <TableCell className="text-xs">
                            <div className="font-medium">{row.ruleCode}</div>
                            <div className="text-muted-foreground">{row.ruleSetCode}</div>
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.evaluated}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.skipped}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {row.skippedReason ?? "—"}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          <div className="px-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <CardTitle className="text-base">Compliance warnings</CardTitle>
                <span className="text-xs text-muted-foreground">
                  {dashboard.header.companyName} · {dashboard.header.periodFrom} → {dashboard.header.periodTo}
                </span>
              </CardHeader>
              <CardContent className="p-0">
                <FindingsTable findings={findings} pageSize={15} />
              </CardContent>
            </Card>
          </div>
        </>
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-muted-foreground">
          <IconLoader2 className="size-4 animate-spin" /> Loading the pre-audit dashboard…
        </div>
      ) : null}
    </ComplianceShell>
  );
}
