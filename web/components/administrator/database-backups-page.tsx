"use client";

import { useCallback, useEffect, useState } from "react";
import { IconAlertTriangle, IconCircleCheck, IconDatabase, IconDatabaseExport, IconLoader, IconRefresh, IconShieldCheck } from "@tabler/icons-react";
import { toast } from "sonner";

import api from "@/lib/api";
import { getHttpErrorMessage, unwrapApiData } from "@/lib/api-response";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AdminPageHeader, AdminPanel, AdminStats, EmptyState, StatusPill, formatAdminTime } from "@/components/administrator/admin-ui";
import { cn } from "@/lib/utils";

type Backup = { id: string; databaseKey: string; databaseName: string; fileName: string; serverPath: string; status: string; createdAt: string };

export function DatabaseBackupsPage() {
  const [data, setData] = useState<{ databases: string[]; items: Backup[] }>({ databases: [], items: [] });
  const [selected, setSelected] = useState("HrDb");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [restore, setRestore] = useState<Backup | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(unwrapApiData((await api.get("database/backups")).data));
      setError("");
    } catch (e) {
      setError(getHttpErrorMessage(e, "Unable to load backups. SuperAdmin access is required."));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  async function run(path: string, body?: unknown) {
    setBusy(true);
    try {
      await api.post(path, body, { timeout: 660000 });
      toast.success("Operation completed.");
      setRestore(null); setPassword(""); setConfirm("");
      await reload();
    } catch (e) {
      toast.error(getHttpErrorMessage(e, "The database operation failed. Review server permissions and backup storage."));
    } finally {
      setBusy(false);
    }
  }

  const verified = data.items.filter((b) => b.status === "Verified");
  const latest = [...data.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Database backups"
        description="Create a real SQL Server backup, verify it, and restore from it when needed. Files are stored on the database server."
        actions={
          <Button variant="outline" size="sm" disabled={busy || loading} onClick={() => void reload()}>
            <IconRefresh className={cn("mr-2 size-4", loading && "animate-spin")} />Refresh
          </Button>
        }
      />

      <AdminStats
        loading={loading}
        className="lg:grid-cols-3"
        items={[
          { label: "Databases", value: data.databases.length, icon: IconDatabase, tone: "blue" },
          { label: "Verified backups", value: verified.length, hint: `${data.items.length} in total`, icon: IconShieldCheck, tone: "green" },
          { label: "Latest backup", value: latest ? latest.databaseName : "—", hint: latest ? formatAdminTime(latest.createdAt) : "None yet", icon: IconDatabaseExport, tone: "violet" },
        ]}
      />

      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">{error}</p>}

      <AdminPanel title="Create a backup" description="The backup is verified straight after it is written.">
        <div className="flex flex-wrap items-end gap-3 p-4">
          <div className="space-y-1.5">
            <Label htmlFor="backup-db" className="text-xs text-muted-foreground">Database</Label>
            <NativeSelect id="backup-db" aria-label="Database" value={selected} disabled={busy} onChange={(e) => setSelected(e.target.value)} className="h-9 w-56">
              {data.databases.map((key) => <option key={key} value={key}>{key}</option>)}
            </NativeSelect>
          </div>
          <Button className="h-9 gap-2" disabled={busy || data.databases.length === 0} onClick={() => void run("database/backup", { databaseKey: selected })}>
            {busy ? <IconLoader className="size-4 animate-spin" /> : <IconDatabaseExport className="size-4" />}
            {busy ? "Working…" : "Create and verify backup"}
          </Button>
        </div>
      </AdminPanel>

      <AdminPanel
        title="Backups"
        footer="SQL Server needs permission to write its backup folder. The authentication database can only be restored with the offline maintenance procedure."
      >
        {data.items.length === 0 ? (
          <EmptyState icon={IconDatabase} title={loading ? "Loading…" : "No backups yet"} description="Backups created here will be listed with their server path." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr className="text-left">
                  <th className="px-4 py-2.5 font-semibold">Database and file</th>
                  <th className="px-4 py-2.5 font-semibold">Created</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.items.map((row) => (
                  <tr key={row.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <p className="font-medium">{row.databaseName}</p>
                      <p className="break-all font-mono text-[11px] text-muted-foreground">{row.serverPath}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs">{formatAdminTime(row.createdAt)}</td>
                    <td className="px-4 py-3">
                      <StatusPill tone={row.status === "Verified" ? "green" : row.status === "Failed" ? "red" : "muted"} dot>{row.status}</StatusPill>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={busy} onClick={() => void run(`database/backups/${row.id}/verify`)}>
                          <IconCircleCheck className="size-4" />Verify
                        </Button>
                        {row.status === "Verified" && row.databaseKey !== "AuthDb" && (
                          <Button size="sm" variant="outline" className="h-8 text-destructive hover:text-destructive" disabled={busy} onClick={() => { setRestore(row); setConfirm(""); setPassword(""); }}>
                            Restore…
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanel>

      <Dialog open={!!restore} onOpenChange={(open) => { if (!open && !busy) { setRestore(null); setPassword(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <IconAlertTriangle className="size-5" />Restore {restore?.databaseName}
            </DialogTitle>
            <DialogDescription>
              This replaces the current database with the backup from {restore ? formatAdminTime(restore.createdAt) : ""} and disconnects everyone using it.
              Create a fresh backup and choose a quiet time first.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="confirm-db">Type <span className="font-mono">{restore?.databaseName}</span> to confirm</Label>
              <Input id="confirm-db" aria-label="Confirm database name" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-pw">Your current password</Label>
              <Input id="confirm-pw" aria-label="Current password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => { setRestore(null); setPassword(""); }}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={busy || !restore || confirm !== restore.databaseName || !password}
              onClick={() => restore && void run(`database/backups/${restore.id}/restore`, { currentPassword: password, confirmDatabase: confirm })}
            >
              {busy && <IconLoader className="mr-2 size-4 animate-spin" />}Replace database
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
