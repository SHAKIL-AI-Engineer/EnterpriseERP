"use client";

import * as React from "react";
import {
  IconAlertTriangle,
  IconLoader2,
  IconRefresh,
  IconShieldCheck,
  IconUserPlus,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ComplianceShell } from "@/components/compliance/compliance-shell";
import { getHttpErrorMessage } from "@/lib/api-response";
import {
  complianceService,
  type AuditorCandidate,
  type AuditorScope,
  type GrantScopeInput,
  type RuleSet,
} from "@/lib/services/compliance";

function iso(date: Date): string {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, "0");
  const d = `${date.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return iso(date);
}

export default function AuditorAccessPage() {
  const [candidates, setCandidates] = React.useState<AuditorCandidate[]>([]);
  const [scopes, setScopes] = React.useState<AuditorScope[]>([]);
  const [locations, setLocations] = React.useState<string[]>([]);
  const [ruleSets, setRuleSets] = React.useState<RuleSet[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [revoke, setRevoke] = React.useState<AuditorScope | null>(null);
  const [revokeReason, setRevokeReason] = React.useState("");

  const [form, setForm] = React.useState<GrantScopeInput>({
    userId: "",
    userName: "",
    workLocations: [],
    ruleSetCodes: [],
    validFrom: iso(new Date()),
    validTo: addDays(90),
    dataFrom: null,
    reason: "",
  });

  const load = React.useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextCandidates, nextScopes, nextLocations, nextSets] = await Promise.all([
        complianceService.candidates(),
        complianceService.scopes(),
        complianceService.workLocations().catch(() => [] as string[]),
        complianceService.ruleSets().catch(() => [] as RuleSet[]),
      ]);
      // Inactive accounts cannot log in, so a scope would be useless. The API also rejects them.
      const activeCandidates = nextCandidates.filter((candidate) => candidate.isActive);
      setCandidates(activeCandidates);
      setScopes(nextScopes);
      setLocations(nextLocations);
      setRuleSets(nextSets);
      if (!form.userId && activeCandidates[0]) {
        setForm((current) => ({
          ...current,
          userId: activeCandidates[0].userId,
          userName: activeCandidates[0].userName,
        }));
      }
    } catch (err) {
      setError(getHttpErrorMessage(err, "Could not load auditor access data."));
    } finally {
      setLoading(false);
    }
  }, [form.userId]);

  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (field: "workLocations" | "ruleSetCodes", value: string) => {
    setForm((current) => ({
      ...current,
      [field]: current[field].includes(value)
        ? current[field].filter((item) => item !== value)
        : [...current[field], value],
    }));
  };

  const grant = async () => {
    if (!form.userId) {
      toast.error("Select a user holding the Buyer Auditor role.");
      return;
    }
    setSaving(true);
    try {
      await complianceService.grantScope(form);
      toast.success("Auditor scope granted.");
      setForm((current) => ({
        ...current,
        workLocations: [],
        ruleSetCodes: [],
        dataFrom: null,
        reason: "",
      }));
      setScopes(await complianceService.scopes());
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Could not grant the scope."));
    } finally {
      setSaving(false);
    }
  };

  const doRevoke = async () => {
    if (!revoke) return;
    try {
      await complianceService.revokeScope(revoke.id, revokeReason);
      toast.success("Scope revoked.");
      setRevoke(null);
      setRevokeReason("");
      setScopes(await complianceService.scopes());
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Could not revoke the scope."));
    }
  };

  const selectUser = (userId: string) => {
    const candidate = candidates.find((item) => item.userId === userId);
    setForm((current) => ({
      ...current,
      userId,
      userName: candidate?.userName ?? candidate?.email ?? "",
    }));
  };

  return (
    <ComplianceShell
      title="Auditor access"
      subtitle="Grant a Buyer Auditor a time-boxed company and factory scope. The auditor can only read the reports for the allowed factories, standards and dates; every view and export is logged."
      actions={
        <Button variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? <IconLoader2 className="size-4 animate-spin" /> : <IconRefresh className="size-4" />}
          Refresh
        </Button>
      }
    >
      {error ? (
        <div className="px-6">
          <Alert variant="destructive">
            <IconAlertTriangle className="size-4" />
            <AlertTitle>Auditor access unavailable</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      <div className="px-6">
        <Alert>
          <IconShieldCheck className="size-4" />
          <AlertTitle>Role first, then scope</AlertTitle>
          <AlertDescription>
            A scope can only be granted to an active user who already holds the{" "}
            <span className="font-semibold">Buyer Auditor</span> role. Assign the role on the Administrator →
            User Management page. The API also enforces read-only access independently of role permissions.
          </AlertDescription>
        </Alert>
      </div>

      <div className="px-6">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <IconUserPlus className="size-4" /> Grant a scope
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label>Buyer Auditor</Label>
                <NativeSelect value={form.userId} onChange={(event) => selectUser(event.target.value)}>
                  <option value="">Select a user</option>
                  {candidates.map((candidate) => (
                    <option key={candidate.userId} value={candidate.userId}>
                      {candidate.fullName ?? candidate.userName} · {candidate.email ?? candidate.userName}
                    </option>
                  ))}
                </NativeSelect>
                {candidates.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    No user holds the Buyer Auditor role yet.
                  </p>
                ) : null}
              </div>
              <div className="space-y-1">
                <Label>Valid from</Label>
                <Input
                  type="date"
                  value={form.validFrom}
                  onChange={(event) => setForm({ ...form, validFrom: event.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Valid to</Label>
                <Input
                  type="date"
                  value={form.validTo}
                  onChange={(event) => setForm({ ...form, validTo: event.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Data from (optional)</Label>
                <Input
                  type="date"
                  value={form.dataFrom ?? ""}
                  onChange={(event) => setForm({ ...form, dataFrom: event.target.value || null })}
                />
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <Label>Factories / work locations</Label>
                <p className="text-[11px] text-muted-foreground">
                  Leave all unchecked to allow every location in the company.
                </p>
                <div className="grid max-h-40 gap-1 overflow-auto rounded-md border p-3 sm:grid-cols-2">
                  {locations.length === 0 ? (
                    <span className="text-xs text-muted-foreground">No work locations found.</span>
                  ) : (
                    locations.map((location) => (
                      <label key={location} className="flex items-center gap-2 text-xs">
                        <Checkbox
                          checked={form.workLocations.includes(location)}
                          onCheckedChange={() => toggle("workLocations", location)}
                        />
                        {location}
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Standards</Label>
                <p className="text-[11px] text-muted-foreground">
                  Leave all unchecked to allow every standard enabled for the company.
                </p>
                <div className="grid max-h-40 gap-1 overflow-auto rounded-md border p-3 sm:grid-cols-2">
                  {ruleSets.map((set) => (
                    <label key={set.code} className="flex items-center gap-2 text-xs">
                      <Checkbox
                        checked={form.ruleSetCodes.includes(set.code)}
                        onCheckedChange={() => toggle("ruleSetCodes", set.code)}
                      />
                      {set.code}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <Label>Reason</Label>
              <Textarea
                value={form.reason}
                onChange={(event) => setForm({ ...form, reason: event.target.value })}
                placeholder="Audit name, buyer, reference and who requested access."
              />
            </div>

            <Button onClick={() => void grant()} disabled={saving || !form.userId}>
              {saving ? <IconLoader2 className="size-4 animate-spin" /> : null}
              Grant scope
            </Button>
          </CardContent>
        </Card>
      </div>

      <div className="px-6">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Scopes</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Validity</TableHead>
                  <TableHead>Factories</TableHead>
                  <TableHead>Standards</TableHead>
                  <TableHead>Data from</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {scopes.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                      No auditor scope has been granted.
                    </TableCell>
                  </TableRow>
                ) : (
                  scopes.map((scope) => (
                    <TableRow key={scope.id}>
                      <TableCell className="text-xs">
                        <div className="font-medium">{scope.userName}</div>
                        <div className="text-[10px] text-muted-foreground">{scope.userId}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={scope.isActive ? "default" : "outline"}>
                          {scope.revokedAt ? "Revoked" : scope.isActive ? "Active" : "Expired"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">
                        {scope.validFrom} → {scope.validTo}
                      </TableCell>
                      <TableCell className="max-w-[200px] text-xs">
                        {scope.workLocations.length ? scope.workLocations.join(", ") : "All"}
                      </TableCell>
                      <TableCell className="max-w-[200px] text-xs">
                        {scope.ruleSetCodes.length ? scope.ruleSetCodes.join(", ") : "All enabled"}
                      </TableCell>
                      <TableCell className="text-xs">{scope.dataFrom ?? "No limit"}</TableCell>
                      <TableCell className="max-w-[240px] text-xs">
                        <div>{scope.reason ?? "—"}</div>
                        {scope.revokedAt ? (
                          <div className="text-[10px] text-muted-foreground">
                            Revoked by {scope.revokedBy}: {scope.revokeReason}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right">
                        {scope.revokedAt ? (
                          <span className="text-[11px] text-muted-foreground">—</span>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => setRevoke(scope)}>
                            Revoke
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!revoke} onOpenChange={(open) => !open && setRevoke(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke the scope for {revoke?.userName}?</DialogTitle>
            <DialogDescription>
              The auditor immediately loses access to this company’s reports. The grant and revocation stay in
              the audit log.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={revokeReason}
            onChange={(event) => setRevokeReason(event.target.value)}
            placeholder="Reason for revoking access."
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevoke(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void doRevoke()} disabled={!revokeReason.trim()}>
              Revoke
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ComplianceShell>
  );
}
