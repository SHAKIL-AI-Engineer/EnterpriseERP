"use client";

import * as React from "react";
import {
  IconAlertTriangle,
  IconCheck,
  IconFilePlus,
  IconLoader2,
  IconPencil,
  IconRefresh,
  IconSend,
  IconShieldCheck,
  IconTrash,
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
import { Switch } from "@/components/ui/switch";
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
import { SeverityBadge } from "@/components/compliance/badges";
import { getHttpErrorMessage } from "@/lib/api-response";
import {
  complianceService,
  type CompanyStandard,
  type RuleDefinition,
  type RuleInput,
  type RuleKind,
  type RuleSet,
  type RuleVersionDetail,
  type Severity,
} from "@/lib/services/compliance";

const severities: Severity[] = ["Critical", "High", "Medium", "Low"];

type RuleForm = {
  code: string;
  name: string;
  kind: string;
  parametersJson: string;
  severity: Severity;
  citation: string;
  sourceUrl: string;
  effectiveFrom: string;
  effectiveTo: string;
  isEnabled: boolean;
  verificationNote: string;
};

function emptyForm(kinds: RuleKind[]): RuleForm {
  return {
    code: "",
    name: "",
    kind: kinds[0]?.kind ?? "",
    parametersJson: "{}",
    severity: "Medium",
    citation: "",
    sourceUrl: "",
    effectiveFrom: "",
    effectiveTo: "",
    isEnabled: true,
    verificationNote: "",
  };
}

function formFromRule(rule: RuleDefinition): RuleForm {
  return {
    code: rule.code,
    name: rule.name,
    kind: rule.kind,
    parametersJson: rule.parametersJson,
    severity: rule.severity,
    citation: rule.citation ?? "",
    sourceUrl: rule.sourceUrl ?? "",
    effectiveFrom: rule.effectiveFrom ?? "",
    effectiveTo: rule.effectiveTo ?? "",
    isEnabled: rule.isEnabled,
    verificationNote: rule.verificationNote ?? "",
  };
}

function toInput(form: RuleForm): RuleInput {
  return {
    code: form.code,
    name: form.name,
    kind: form.kind,
    parametersJson: form.parametersJson,
    severity: form.severity,
    citation: form.citation || null,
    sourceUrl: form.sourceUrl || null,
    effectiveFrom: form.effectiveFrom || null,
    effectiveTo: form.effectiveTo || null,
    isEnabled: form.isEnabled,
    verificationNote: form.verificationNote || null,
  };
}

export default function ComplianceRulesPage() {
  const [sets, setSets] = React.useState<RuleSet[]>([]);
  const [kinds, setKinds] = React.useState<RuleKind[]>([]);
  const [standards, setStandards] = React.useState<CompanyStandard[]>([]);
  const [selectedCode, setSelectedCode] = React.useState("");
  const [selectedVersionId, setSelectedVersionId] = React.useState("");
  const [detail, setDetail] = React.useState<RuleVersionDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [ruleDialog, setRuleDialog] = React.useState(false);
  const [editingRule, setEditingRule] = React.useState<RuleDefinition | null>(null);
  const [form, setForm] = React.useState<RuleForm>(emptyForm([]));
  const [saving, setSaving] = React.useState(false);
  const [verifyRule, setVerifyRule] = React.useState<RuleDefinition | null>(null);
  const [verifyNote, setVerifyNote] = React.useState("");
  const [deleteRule, setDeleteRule] = React.useState<RuleDefinition | null>(null);
  const [publishOpen, setPublishOpen] = React.useState(false);
  const [versionDialog, setVersionDialog] = React.useState(false);
  const [versionNotes, setVersionNotes] = React.useState("");
  const [versionEffectiveFrom, setVersionEffectiveFrom] = React.useState("");
  const [companyCodes, setCompanyCodes] = React.useState<string[]>([]);

  const selectedSet = sets.find((set) => set.code === selectedCode) ?? null;

  const refreshSets = React.useCallback(async (keepVersionId?: string) => {
    const nextSets = await complianceService.ruleSets();
    setSets(nextSets);
    const set = nextSets.find((item) => item.code === selectedCode) ?? nextSets[0] ?? null;
    if (!set) return;
    setSelectedCode(set.code);
    const preferred =
      nextSets
        .find((item) => item.code === set.code)
        ?.versions.find((version) => version.id === (keepVersionId ?? selectedVersionId)) ??
      set.versions[0];
    if (preferred) setSelectedVersionId(preferred.id);
    return { nextSets, set, preferred };
  }, [selectedCode, selectedVersionId]);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextSets, nextKinds, nextStandards] = await Promise.all([
        complianceService.ruleSets(),
        complianceService.ruleKinds(),
        complianceService.companyStandards(),
      ]);
      setSets(nextSets);
      setKinds(nextKinds);
      setStandards(nextStandards);
      setCompanyCodes(nextStandards.filter((item) => item.isEnabled).map((item) => item.code));
      const set = nextSets[0] ?? null;
      if (set) {
        setSelectedCode(set.code);
        setSelectedVersionId(set.versions[0]?.id ?? "");
      }
    } catch (err) {
      setError(getHttpErrorMessage(err, "Could not load the rule sets."));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  React.useEffect(() => {
    if (selectedCode) {
      const set = sets.find((item) => item.code === selectedCode);
      if (set && !set.versions.some((version) => version.id === selectedVersionId)) {
        setSelectedVersionId(set.versions[0]?.id ?? "");
      }
    }
  }, [selectedCode, sets, selectedVersionId]);

  React.useEffect(() => {
    if (!selectedVersionId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    complianceService
      .ruleVersion(selectedVersionId)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((err) => {
        if (!cancelled) toast.error(getHttpErrorMessage(err, "Could not load this version."));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedVersionId]);

  const openAddRule = () => {
    setEditingRule(null);
    setForm(emptyForm(kinds));
    setRuleDialog(true);
  };

  const openEditRule = (rule: RuleDefinition) => {
    setEditingRule(rule);
    setForm(formFromRule(rule));
    setRuleDialog(true);
  };

  const saveRule = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      if (editingRule) {
        await complianceService.updateRule(detail.version.id, editingRule.id, toInput(form));
        toast.success("Rule updated. Verification was reset because the content changed.");
      } else {
        await complianceService.addRule(detail.version.id, toInput(form));
        toast.success("Rule added to the draft version.");
      }
      setRuleDialog(false);
      await refreshSets(detail.version.id);
      const updated = await complianceService.ruleVersion(detail.version.id);
      setDetail(updated);
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Could not save the rule."));
    } finally {
      setSaving(false);
    }
  };

  const createDraft = async () => {
    if (!selectedSet) return;
    try {
      const draft = await complianceService.createDraft(selectedSet.code);
      toast.success(`Draft version ${draft.version.versionNo} created.`);
      await refreshSets(draft.version.id);
      setSelectedVersionId(draft.version.id);
      setDetail(draft);
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Could not create a draft."));
    }
  };

  const saveVersion = async () => {
    if (!detail) return;
    try {
      const updated = await complianceService.updateDraft(detail.version.id, {
        effectiveFrom: versionEffectiveFrom,
        notes: versionNotes || null,
      });
      setDetail(updated);
      setVersionDialog(false);
      toast.success("Draft settings saved.");
      await refreshSets(detail.version.id);
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Could not update the draft."));
    }
  };

  const doVerify = async () => {
    if (!detail || !verifyRule) return;
    try {
      await complianceService.verifyRule(detail.version.id, verifyRule.id, verifyNote);
      toast.success(`${verifyRule.code} marked verified.`);
      setVerifyRule(null);
      setVerifyNote("");
      setDetail(await complianceService.ruleVersion(detail.version.id));
      await refreshSets(detail.version.id);
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Could not verify the rule."));
    }
  };

  const doDelete = async () => {
    if (!detail || !deleteRule) return;
    try {
      await complianceService.deleteRule(detail.version.id, deleteRule.id);
      toast.success(`${deleteRule.code} removed from the draft.`);
      setDeleteRule(null);
      setDetail(await complianceService.ruleVersion(detail.version.id));
      await refreshSets(detail.version.id);
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Could not delete the rule."));
    }
  };

  const doPublish = async () => {
    if (!detail) return;
    try {
      const published = await complianceService.publish(detail.version.id);
      toast.success(`Version ${published.version.versionNo} published.`);
      setPublishOpen(false);
      setDetail(published);
      await refreshSets(detail.version.id);
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Could not publish this version."));
    }
  };

  const saveCompanyStandards = async () => {
    try {
      const next = await complianceService.setCompanyStandards(companyCodes);
      setStandards(next);
      setCompanyCodes(next.filter((item) => item.isEnabled).map((item) => item.code));
      toast.success("Company standards updated.");
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Could not update company standards."));
    }
  };

  const toggleCompanyCode = (code: string) => {
    setCompanyCodes((current) =>
      current.includes(code) ? current.filter((item) => item !== code) : [...current, code],
    );
  };

  const isDraft = detail?.version.status === "Draft";
  const unverified = detail?.rules.filter(
    (rule) => rule.isEnabled && rule.verificationStatus !== "Verified",
  ).length ?? 0;

  return (
    <ComplianceShell
      title="Compliance rule sets"
      subtitle="Legal requirements and buyer standards are configured separately. Legal thresholds and buyer-code rules are versioned, verified against a cited source and published; published versions become immutable."
      actions={
        <>
          <Button variant="outline" onClick={() => void loadAll()} disabled={loading}>
            {loading ? <IconLoader2 className="size-4 animate-spin" /> : <IconRefresh className="size-4" />}
            Refresh
          </Button>
          {selectedSet ? (
            <Button variant="outline" onClick={() => void createDraft()}>
              <IconFilePlus className="size-4" /> New draft
            </Button>
          ) : null}
        </>
      }
    >
      {error ? (
        <div className="px-6">
          <Alert variant="destructive">
            <IconAlertTriangle className="size-4" />
            <AlertTitle>Rule sets unavailable</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      <div className="px-6">
        <Alert>
          <IconShieldCheck className="size-4" />
          <AlertTitle>Verification is required before publication</AlertTitle>
          <AlertDescription>
            No threshold is treated as a confirmed legal requirement until an authorized compliance administrator
            records what was checked against the official source. Legal rules are always applied; buyer standards
            are enabled per company.
          </AlertDescription>
        </Alert>
      </div>

      {sets.length > 0 ? (
        <div className="px-6">
          <div className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1">
            {sets.map((set) => (
              <button
                key={set.code}
                type="button"
                onClick={() => setSelectedCode(set.code)}
                className={
                  selectedCode === set.code
                    ? "rounded-md bg-background px-3 py-1.5 text-sm font-medium shadow-sm"
                    : "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
                }
              >
                {set.code}
                <span className="ml-2 text-[10px] uppercase text-muted-foreground">{set.category}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {selectedSet ? (
        <div className="px-6">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    {selectedSet.name}
                    <Badge variant={selectedSet.category === "Legal" ? "default" : "secondary"}>
                      {selectedSet.category}
                    </Badge>
                  </CardTitle>
                  <p className="mt-1 max-w-3xl text-xs text-muted-foreground">{selectedSet.description}</p>
                  {selectedSet.scopeNote ? (
                    <p className="mt-1 max-w-3xl text-[11px] text-muted-foreground">{selectedSet.scopeNote}</p>
                  ) : null}
                  {selectedSet.sourceUrl ? (
                    <a
                      className="mt-1 inline-block text-[11px] underline"
                      href={selectedSet.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Official source
                    </a>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="rule-version">Version</Label>
                    <NativeSelect
                      id="rule-version"
                      value={selectedVersionId}
                      onChange={(event) => setSelectedVersionId(event.target.value)}
                    >
                      {selectedSet.versions.map((version) => (
                        <option key={version.id} value={version.id}>
                          v{version.versionNo} · {version.status} · {version.effectiveFrom}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  {isDraft ? (
                    <>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setVersionEffectiveFrom(detail?.version.effectiveFrom ?? "");
                          setVersionNotes(detail?.version.notes ?? "");
                          setVersionDialog(true);
                        }}
                      >
                        Edit draft
                      </Button>
                      <Button onClick={() => setPublishOpen(true)}>
                        <IconSend className="size-4" /> Publish
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {detailLoading || !detail ? (
                <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                  <IconLoader2 className="size-4 animate-spin" /> Loading version…
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                    <Badge variant="outline">{detail.version.status}</Badge>
                    <span>Effective {detail.version.effectiveFrom}</span>
                    {detail.version.effectiveTo ? <span>to {detail.version.effectiveTo}</span> : null}
                    <span>{detail.rules.length} rules</span>
                    {detail.version.contentHash ? (
                      <span title={detail.version.contentHash}>
                        Hash {detail.version.contentHash.slice(0, 12)}…
                      </span>
                    ) : null}
                    {detail.version.publishedBy ? (
                      <span>
                        Published by {detail.version.publishedBy} on{" "}
                        {detail.version.publishedAt
                          ? new Date(detail.version.publishedAt).toLocaleString()
                          : "—"}
                      </span>
                    ) : null}
                  </div>

                  {isDraft && unverified > 0 ? (
                    <Alert>
                      <IconAlertTriangle className="size-4" />
                      <AlertTitle>{unverified} enabled rule(s) are unverified</AlertTitle>
                      <AlertDescription>
                        The version cannot be published until every enabled rule has a verification note.
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  {isDraft ? (
                    <div>
                      <Button size="sm" onClick={openAddRule}>
                        <IconFilePlus className="size-4" /> Add rule
                      </Button>
                    </div>
                  ) : null}

                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Rule</TableHead>
                          <TableHead>Kind</TableHead>
                          <TableHead>Parameters</TableHead>
                          <TableHead>Severity</TableHead>
                          <TableHead>Verification</TableHead>
                          <TableHead>Effective</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detail.rules.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                              No rules in this version.
                            </TableCell>
                          </TableRow>
                        ) : (
                          detail.rules.map((rule) => (
                            <TableRow key={rule.id}>
                              <TableCell className="text-xs">
                                <div className="font-semibold">{rule.code}</div>
                                <div>{rule.name}</div>
                                {rule.citation ? (
                                  <div className="text-[10px] text-muted-foreground">{rule.citation}</div>
                                ) : null}
                                {!rule.isEnabled ? (
                                  <Badge variant="outline" className="mt-1 text-[10px]">
                                    Disabled
                                  </Badge>
                                ) : null}
                              </TableCell>
                              <TableCell className="text-xs">{rule.kind}</TableCell>
                              <TableCell className="max-w-[220px] truncate text-[11px] text-muted-foreground">
                                {rule.parametersJson}
                              </TableCell>
                              <TableCell>
                                <SeverityBadge severity={rule.severity} />
                              </TableCell>
                              <TableCell className="text-xs">
                                <Badge
                                  variant={rule.verificationStatus === "Verified" ? "default" : "outline"}
                                >
                                  {rule.verificationStatus}
                                </Badge>
                                {rule.verifiedBy ? (
                                  <div className="mt-1 text-[10px] text-muted-foreground">
                                    {rule.verifiedBy}
                                  </div>
                                ) : null}
                              </TableCell>
                              <TableCell className="text-[11px] text-muted-foreground">
                                {rule.effectiveFrom ?? "Version start"}
                                {rule.effectiveTo ? ` → ${rule.effectiveTo}` : ""}
                              </TableCell>
                              <TableCell>
                                <div className="flex justify-end gap-1">
                                  {isDraft ? (
                                    <>
                                      <Button size="icon" variant="ghost" onClick={() => openEditRule(rule)}>
                                        <IconPencil className="size-4" />
                                      </Button>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        onClick={() => {
                                          setVerifyRule(rule);
                                          setVerifyNote(rule.verificationNote ?? "");
                                        }}
                                      >
                                        <IconCheck className="size-4" />
                                      </Button>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        onClick={() => setDeleteRule(rule)}
                                      >
                                        <IconTrash className="size-4" />
                                      </Button>
                                    </>
                                  ) : (
                                    <span className="text-[11px] text-muted-foreground">Locked</span>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <div className="px-6">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Company standards</CardTitle>
            <p className="text-xs text-muted-foreground">
              Which standards are applied when this company is evaluated. The legal rule set cannot be switched
              off.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-2 md:grid-cols-2">
              {standards.map((item) => (
                <label
                  key={item.code}
                  className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm"
                >
                  <span>
                    <span className="font-medium">{item.name}</span>
                    <span className="ml-2 text-[10px] uppercase text-muted-foreground">{item.category}</span>
                    {!item.hasPublishedVersion ? (
                      <span className="ml-2 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                        Not published
                      </span>
                    ) : null}
                  </span>
                  <Switch
                    checked={item.category === "Legal" || companyCodes.includes(item.code)}
                    disabled={item.category === "Legal"}
                    onCheckedChange={() => toggleCompanyCode(item.code)}
                  />
                </label>
              ))}
            </div>
            <Button onClick={() => void saveCompanyStandards()}>Save company standards</Button>
          </CardContent>
        </Card>
      </div>

      {/* Rule editor */}
      <Dialog open={ruleDialog} onOpenChange={setRuleDialog}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editingRule ? `Edit ${editingRule.code}` : "Add rule"}</DialogTitle>
            <DialogDescription>
              Changing content resets verification. Thresholds must come from the cited official source.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Code</Label>
              <Input
                value={form.code}
                onChange={(event) => setForm({ ...form, code: event.target.value })}
                placeholder="BLA-HOURS-DAILY"
              />
            </div>
            <div className="space-y-1">
              <Label>Name</Label>
              <Input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="Daily working hours"
              />
            </div>
            <div className="space-y-1">
              <Label>Evaluator kind</Label>
              <NativeSelect
                value={form.kind}
                onChange={(event) => setForm({ ...form, kind: event.target.value })}
              >
                <option value="">Select a kind</option>
                {kinds.map((kind) => (
                  <option key={kind.kind} value={kind.kind}>
                    {kind.kind}
                  </option>
                ))}
              </NativeSelect>
              {kinds.find((kind) => kind.kind === form.kind) ? (
                <p className="text-[11px] text-muted-foreground">
                  {kinds.find((kind) => kind.kind === form.kind)?.description} Parameters:{" "}
                  {kinds.find((kind) => kind.kind === form.kind)?.parameters.join(", ") || "none"}
                </p>
              ) : null}
            </div>
            <div className="space-y-1">
              <Label>Severity</Label>
              <NativeSelect
                value={form.severity}
                onChange={(event) => setForm({ ...form, severity: event.target.value as Severity })}
              >
                {severities.map((severity) => (
                  <option key={severity} value={severity}>
                    {severity}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Parameters (JSON)</Label>
              <Textarea
                className="min-h-24 font-mono text-xs"
                value={form.parametersJson}
                onChange={(event) => setForm({ ...form, parametersJson: event.target.value })}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Citation</Label>
              <Input
                value={form.citation}
                onChange={(event) => setForm({ ...form, citation: event.target.value })}
                placeholder="BLA 2006 s.102"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Source URL</Label>
              <Input
                value={form.sourceUrl}
                onChange={(event) => setForm({ ...form, sourceUrl: event.target.value })}
                placeholder="https://bdlaws.minlaw.gov.bd/..."
              />
            </div>
            <div className="space-y-1">
              <Label>Effective from (rule)</Label>
              <Input
                type="date"
                value={form.effectiveFrom}
                onChange={(event) => setForm({ ...form, effectiveFrom: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Effective to (rule)</Label>
              <Input
                type="date"
                value={form.effectiveTo}
                onChange={(event) => setForm({ ...form, effectiveTo: event.target.value })}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Verification note</Label>
              <Textarea
                value={form.verificationNote}
                onChange={(event) => setForm({ ...form, verificationNote: event.target.value })}
                placeholder="What was checked, against which source/date."
              />
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Switch
                checked={form.isEnabled}
                onCheckedChange={(checked) => setForm({ ...form, isEnabled: checked })}
              />
              Rule is enabled
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRuleDialog(false)}>
              Cancel
            </Button>
            <Button onClick={() => void saveRule()} disabled={saving}>
              {saving ? <IconLoader2 className="size-4 animate-spin" /> : null}
              Save rule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Verify */}
      <Dialog open={!!verifyRule} onOpenChange={(open) => !open && setVerifyRule(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Verify {verifyRule?.code}</DialogTitle>
            <DialogDescription>
              Record the official source, clause and date you checked. This marks the rule verified for this
              draft version only.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            className="min-h-28"
            value={verifyNote}
            onChange={(event) => setVerifyNote(event.target.value)}
            placeholder="Checked BLA 2006 s.102 on bdlaws.minlaw.gov.bd, 9 Dec 2026."
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setVerifyRule(null)}>
              Cancel
            </Button>
            <Button onClick={() => void doVerify()} disabled={verifyNote.trim().length < 10}>
              Mark verified
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <Dialog open={!!deleteRule} onOpenChange={(open) => !open && setDeleteRule(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {deleteRule?.code}?</DialogTitle>
            <DialogDescription>
              The rule is removed from this draft version. The change is written to the audit log.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteRule(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void doDelete()}>
              Remove rule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Publish */}
      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish version {detail?.version.versionNo}?</DialogTitle>
            <DialogDescription>
              The version becomes immutable and applies from {detail?.version.effectiveFrom}. The previously
              published version is retired the day before.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void doPublish()}>Publish</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Draft header */}
      <Dialog open={versionDialog} onOpenChange={setVersionDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Draft version settings</DialogTitle>
            <DialogDescription>Effective date and internal notes. Rule content is edited in the table.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Effective from</Label>
              <Input
                type="date"
                value={versionEffectiveFrom}
                onChange={(event) => setVersionEffectiveFrom(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Notes</Label>
              <Textarea value={versionNotes} onChange={(event) => setVersionNotes(event.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVersionDialog(false)}>
              Cancel
            </Button>
            <Button onClick={() => void saveVersion()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ComplianceShell>
  );
}
