"use client";

import * as React from "react";
import {
  IconAlertTriangle,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconLoader2,
  IconRefresh,
  IconShieldCheck,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ComplianceShell } from "@/components/compliance/compliance-shell";
import { getHttpErrorMessage } from "@/lib/api-response";
import {
  auditActions,
  complianceService,
  type AuditChainCheck,
  type AuditLogPage,
} from "@/lib/services/compliance";

function iso(date: Date): string {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, "0");
  const d = `${date.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const pageSize = 50;

export default function ComplianceAuditLogPage() {
  const [log, setLog] = React.useState<AuditLogPage | null>(null);
  const [chain, setChain] = React.useState<AuditChainCheck | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [action, setAction] = React.useState("");
  const [actor, setActor] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState(iso(new Date()));
  const [allCompanies, setAllCompanies] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const load = React.useCallback(
    async (targetPage = 1) => {
      setLoading(true);
      setError("");
      try {
        const data = await complianceService.auditLog({
          action: action || undefined,
          actor: actor || undefined,
          from: from || undefined,
          to: to || undefined,
          allCompanies,
          page: targetPage,
          pageSize,
        });
        setLog(data);
        setPage(data.page);
      } catch (err) {
        setLog(null);
        setError(getHttpErrorMessage(err, "Could not load the audit log."));
      } finally {
        setLoading(false);
      }
    },
    [action, actor, from, to, allCompanies],
  );

  React.useEffect(() => {
    void load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verify = async () => {
    try {
      const result = await complianceService.verifyAuditLog();
      setChain(result);
      if (result.isValid) toast.success(`Audit chain verified across ${result.eventsChecked} events.`);
      else toast.error("The audit chain is broken.");
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Could not verify the audit chain."));
    }
  };

  const totalPages = log ? Math.max(1, Math.ceil(log.totalCount / log.pageSize)) : 1;

  return (
    <ComplianceShell
      title="Immutable compliance audit log"
      subtitle="Append-only, hash-chained record of report views, exports, denied access attempts and administrative changes. Rows cannot be updated or deleted through the application."
      actions={
        <>
          <Button variant="outline" onClick={() => void load(page)} disabled={loading}>
            {loading ? <IconLoader2 className="size-4 animate-spin" /> : <IconRefresh className="size-4" />}
            Refresh
          </Button>
          <Button onClick={() => void verify()}>
            <IconShieldCheck className="size-4" /> Verify chain
          </Button>
        </>
      }
    >
      {chain ? (
        <div className="px-6">
          <Alert variant={chain.isValid ? "default" : "destructive"}>
            {chain.isValid ? <IconCheck className="size-4" /> : <IconAlertTriangle className="size-4" />}
            <AlertTitle>{chain.isValid ? "Audit chain intact" : "Audit chain broken"}</AlertTitle>
            <AlertDescription>
              {chain.isValid
                ? `${chain.eventsChecked} events verified. Each row's hash matches its content and the previous row.`
                : `${chain.problem ?? "The chain does not match."}${
                    chain.firstBrokenId ? ` First broken event: ${chain.firstBrokenId}.` : ""
                  }`}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      <div className="px-6">
        <Card>
          <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
            <div className="space-y-1">
              <Label>Action</Label>
              <NativeSelect value={action} onChange={(event) => setAction(event.target.value)}>
                <option value="">All actions</option>
                {auditActions.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label>Actor</Label>
              <Input value={actor} onChange={(event) => setActor(event.target.value)} placeholder="Name or user id" />
            </div>
            <div className="space-y-1">
              <Label>From</Label>
              <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>To</Label>
              <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
            </div>
            <label className="flex items-end gap-2 pb-2 text-sm">
              <Switch checked={allCompanies} onCheckedChange={setAllCompanies} />
              All companies
            </label>
            <div className="flex items-end">
              <Button className="w-full" onClick={() => void load(1)} disabled={loading}>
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
            <AlertTitle>Audit log unavailable</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      <div className="px-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-base">Events</CardTitle>
            <span className="text-xs text-muted-foreground">
              {log ? `${log.totalCount} events · page ${log.page} of ${totalPages}` : "—"}
            </span>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Occurred (UTC)</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Resource</TableHead>
                  <TableHead>Company / factory</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead>Outcome</TableHead>
                  <TableHead>IP</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!log || log.items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-sm text-muted-foreground">
                      {loading ? "Loading…" : "No audit events match these filters."}
                    </TableCell>
                  </TableRow>
                ) : (
                  log.items.map((event) => (
                    <TableRow key={event.id}>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums">
                        {new Date(event.occurredAt).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium">{event.actorName ?? event.actorUserId ?? "system"}</div>
                        <div className="max-w-[180px] truncate text-[10px] text-muted-foreground">
                          {event.actorRoles ?? "—"}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={event.outcome === "Denied" ? "destructive" : "outline"}>
                          {event.action}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div>{event.resourceType ?? "—"}</div>
                        <div className="max-w-[150px] truncate text-[10px] text-muted-foreground">
                          {event.resourceId ?? ""}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[160px] text-xs">
                        <div className="truncate">{event.companyId ?? "—"}</div>
                        <div className="truncate text-[10px] text-muted-foreground">
                          {event.workLocation ?? ""}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums">
                        {event.periodFrom ?? "—"}
                        {event.periodTo ? ` → ${event.periodTo}` : ""}
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant={event.outcome === "Denied" ? "destructive" : "default"}>
                          {event.outcome}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">{event.ipAddress ?? "—"}</TableCell>
                      <TableCell className="max-w-[320px] text-xs">
                        {event.detailsJson ? (
                          <details>
                            <summary className="cursor-pointer text-[11px] text-muted-foreground">
                              View details
                            </summary>
                            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-[10px]">
                              {event.detailsJson}
                            </pre>
                          </details>
                        ) : (
                          "—"
                        )}
                        <div className="mt-1 truncate text-[9px] text-muted-foreground" title={event.hash}>
                          hash {event.hash.slice(0, 12)}…
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <div className="flex items-center justify-end gap-2 px-6">
        <Button
          variant="outline"
          size="sm"
          onClick={() => void load(page - 1)}
          disabled={loading || page <= 1}
        >
          <IconChevronLeft className="size-4" /> Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void load(page + 1)}
          disabled={loading || page >= totalPages}
        >
          Next <IconChevronRight className="size-4" />
        </Button>
        {chain && !chain.isValid ? (
          <Badge variant="destructive">
            <IconX className="mr-1 size-3" /> Chain failed
          </Badge>
        ) : null}
      </div>
    </ComplianceShell>
  );
}
