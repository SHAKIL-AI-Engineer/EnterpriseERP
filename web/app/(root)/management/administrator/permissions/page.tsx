"use client"

import * as React from "react"
import {
    IconShieldLock,
    IconLock,
    IconPlus,
    IconUsers,
    IconKey,
    IconDotsVertical,
    IconEdit,
    IconTrash,
    IconEye,
    IconHistory,
    IconCheck,
    IconRefresh,
    IconSettings,
    IconShieldCheck,
    IconCrown,
} from "@tabler/icons-react"
import { AdminPageHeader, AdminPanel, AdminStats, StatusPill, useIsSuperAdmin } from "@/components/administrator/admin-ui"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/data-table"
import { ColumnDef } from "@tanstack/react-table"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { Card, CardContent } from "@/components/ui/card"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { authService, type RoleDetails, type UpdatePermissionDto } from "@/lib/services/auth"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"

type EnhancedRole = RoleDetails & {
    permissions: string[]
    accessMode: string
    status: "Active" | "Draft" | "Archived"
    lastUpdated: string
}

export default function PermissionsPage() {
    const superAdmin = useIsSuperAdmin()
    const [permissionSearch, setPermissionSearch] = React.useState("")
    const [roles, setRoles] = React.useState<EnhancedRole[]>([])
    const [isLoading, setIsLoading] = React.useState(true)
    const [isRefreshing, setIsRefreshing] = React.useState(false)

    // Data State
    const [allPermissions, setAllPermissions] = React.useState<string[]>([])

    // Create Role State
    const [isCreateDialogOpen, setIsCreateDialogOpen] = React.useState(false)
    const [newRoleName, setNewRoleName] = React.useState("")
    const [newRoleAccessMode, setNewRoleAccessMode] = React.useState("Full")
    const [isCreating, setIsCreating] = React.useState(false)

    // Edit Permissions State
    const [isPermissionDialogOpen, setIsPermissionDialogOpen] = React.useState(false)
    const [selectedRole, setSelectedRole] = React.useState<EnhancedRole | null>(null)
    const [selectedPermissions, setSelectedPermissions] = React.useState<string[]>([])
    const [isSavingPermissions, setIsSavingPermissions] = React.useState(false)

    const fetchData = React.useCallback(async (silent = false) => {
        if (silent) setIsRefreshing(true)
        else setIsLoading(true)

        try {
            const [rolesData, permissionsData] = await Promise.all([
                authService.getRoles(),
                authService.getAllPermissions(),
            ])

            // Enhance roles with permissions data specifically for that role
            const enhancedData: EnhancedRole[] = rolesData.map(role => ({
                ...role,
                permissions: role.permissions ?? [],
                accessMode: role.accessMode ?? "Full",
                status: "Active",
                lastUpdated: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
            }))

            setRoles(enhancedData)
            setAllPermissions(permissionsData)
        } catch (error: any) {
            toast.error("Failed to load Authority Matrix", {
                description: error.response?.data?.message || "Verify your administrative permissions."
            })
        } finally {
            setIsLoading(false)
            setIsRefreshing(false)
        }
    }, [])

    React.useEffect(() => {
        fetchData()
    }, [fetchData])

    const handleCreateRole = async () => {
        if (!newRoleName) return
        setIsCreating(true)
        try {
            const result = await authService.createRole(newRoleName, newRoleAccessMode)
            if (result.success) {
                toast.success("Identity Role Created", {
                    description: `New authority level "${newRoleName}" added to system.`
                })
                setIsCreateDialogOpen(false)
                setNewRoleName("")
                setNewRoleAccessMode("Full")
                fetchData(true)
            } else {
                toast.error("Creation Failed", { description: result.message })
            }
        } catch (error: any) {
            toast.error("Creation Failed", {
                description: error.response?.data?.message || "Role might already exist."
            })
        } finally {
            setIsCreating(false)
        }
    }

    const openPermissionEditor = async (role: EnhancedRole) => {
        setSelectedRole(role)
        setIsPermissionDialogOpen(true)
        try {
            const data = await authService.getRolePermissions(role.name)
            setSelectedPermissions(data.permissions)
        } catch (error) {
            toast.error("Failed to fetch role permissions")
        }
    }

    const handleSavePermissions = async () => {
        if (!selectedRole) return
        setIsSavingPermissions(true)
        try {
            const dto: UpdatePermissionDto = {
                roleId: selectedRole.id,
                permissions: selectedPermissions
            }
            const result = await authService.updateRolePermissions(dto)
            if (result.success) {
                toast.success("Permissions Updated", {
                    description: `Access scope for ${selectedRole.name} has been updated.`
                })
                setIsPermissionDialogOpen(false)
            } else {
                toast.error("Update Failed", { description: result.message })
            }
        } catch (error: any) {
            toast.error("Update Failed", {
                description: error.response?.data?.message || "Something went wrong."
            })
        } finally {
            setIsSavingPermissions(false)
        }
    }

    const handleAccessModeChange = async (role: EnhancedRole, mode: string) => {
        try {
            const result = await authService.updateRoleAccessMode(role.id, mode)
            if (result.success) {
                setRoles(prev => prev.map(r => r.id === role.id ? { ...r, accessMode: mode } : r))
                toast.success("Data access updated", {
                    description: `${role.name} is now ${mode === "Full" ? "full access" : mode === "ReadOnly" ? "read-only" : "no data access"}.`
                })
            } else {
                toast.error("Update failed", { description: result.message })
            }
        } catch (error: any) {
            toast.error("Update failed", {
                description: error.response?.data?.message || "Could not change access mode."
            })
        }
    }

    const togglePermission = (perm: string) => {
        if (!superAdmin || selectedRole?.name === "SuperAdmin") return
        setSelectedPermissions(prev =>
            prev.includes(perm)
                ? prev.filter(p => p !== perm)
                : [...prev, perm]
        )
    }

    const columns: ColumnDef<EnhancedRole>[] = [
        {
            accessorKey: "name",
            header: "Role",
            cell: ({ row }) => {
                const role = row.original
                const special = role.name === "SuperAdmin" ? "Full control of every module" : role.name === "Admin" ? "Administers users and operations" : null
                return (
                    <div className="flex items-center gap-3">
                        <span
                            className={cn(
                                "flex size-9 items-center justify-center rounded-xl text-xs font-semibold",
                                role.name === "SuperAdmin"
                                    ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                                    : "bg-primary/10 text-primary",
                            )}
                        >
                            {role.name === "SuperAdmin" ? <IconCrown className="size-4" /> : role.name.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="flex min-w-0 flex-col">
                            <span className="truncate text-sm font-medium">{role.name}</span>
                            {special && <span className="text-[11px] text-muted-foreground">{special}</span>}
                        </div>
                    </div>
                )
            }
        },
        {
            accessorKey: "userCount",
            header: "Users",
            meta: { align: "center" },
            cell: ({ row }) => <span className="tabular-nums">{row.original.userCount}</span>,
        },
        {
            id: "permissionCount",
            header: "Permissions",
            meta: { align: "center" },
            cell: ({ row }) => {
                const role = row.original
                if (role.name === "SuperAdmin") return <StatusPill tone="amber">All</StatusPill>
                return (
                    <span className="tabular-nums">
                        {role.permissions.length}
                        <span className="text-muted-foreground"> / {allPermissions.length}</span>
                    </span>
                )
            },
        },
        {
            accessorKey: "accessMode",
            header: "Data access",
            cell: ({ row }) => {
                const role = row.original
                const locked = role.name === "SuperAdmin"
                return (
                    <Select
                        value={role.accessMode}
                        onValueChange={(value) => handleAccessModeChange(role, value)}
                        disabled={locked}
                    >
                        <SelectTrigger className="h-8 w-[150px] text-xs">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="Full">Full access</SelectItem>
                            <SelectItem value="ReadOnly">Read-only</SelectItem>
                            <SelectItem value="NoData">No data</SelectItem>
                        </SelectContent>
                    </Select>
                )
            }
        },
        {
            id: "actions",
            header: "",
            meta: { align: "right" },
            cell: ({ row }) => (
                <Button size="sm" variant="ghost" className="h-8 gap-1.5" onClick={() => openPermissionEditor(row.original)}>
                    {superAdmin && row.original.name !== "SuperAdmin" ? <IconSettings className="size-4" /> : <IconEye className="size-4" />}
                    {superAdmin && row.original.name !== "SuperAdmin" ? "Permissions" : "View"}
                </Button>
            )
        }
    ]

    const groupedPermissions = React.useMemo(() => {
        const groups: Record<string, string[]> = {}
        allPermissions.forEach(perm => {
            const name = permissionGroup(perm)
            ;(groups[name] ??= []).push(perm)
        })
        return Object.fromEntries(Object.entries(groups).sort(([a], [b]) => a.localeCompare(b)))
    }, [allPermissions])

    const editable = superAdmin && selectedRole?.name !== "SuperAdmin"
    const q = permissionSearch.trim().toLowerCase()

    return (
        <div className="flex flex-col gap-5">
            <AdminPageHeader
                title="Roles & permissions"
                description="A role is a set of permissions. Give users roles on the Users page; set what each role may see and do here."
                actions={
                    <>
                        <Button variant="outline" size="sm" onClick={() => fetchData(true)} disabled={isLoading || isRefreshing}>
                            <IconRefresh className={cn("size-4 mr-2", (isLoading || isRefreshing) && "animate-spin")} />
                            Refresh
                        </Button>
                        {superAdmin && (
                            <Button size="sm" onClick={() => setIsCreateDialogOpen(true)}>
                                <IconPlus className="size-4 mr-2" />
                                Add role
                            </Button>
                        )}
                    </>
                }
            />

            <AdminStats
                loading={isLoading}
                items={[
                    { label: "Roles", value: roles.length, icon: IconShieldLock, tone: "blue" },
                    { label: "Permissions available", value: allPermissions.length, hint: `${Object.keys(groupedPermissions).length} modules`, icon: IconKey, tone: "violet" },
                    { label: "Role assignments", value: roles.reduce((acc, r) => acc + r.userCount, 0), icon: IconUsers, tone: "green" },
                    {
                        label: "Limited data access",
                        value: roles.filter(r => r.accessMode !== "Full").length,
                        hint: "Read-only or no-data roles",
                        icon: IconLock,
                        tone: "amber",
                    },
                ]}
            />

            <AdminPanel
                footer={
                    superAdmin
                        ? "Data access: Full can change data, Read-only can only view, No data can sign in but sees no records. The SuperAdmin role always keeps full access."
                        : "Only a Superadmin can add roles or change their permissions. You can change a role's data access."
                }
            >
                <DataTable
                    data={roles}
                    columns={columns}
                    searchKey="name"
                    showColumnCustomizer={false}
                    isLoading={isLoading || isRefreshing}
                />
            </AdminPanel>

            <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Add role</DialogTitle>
                        <DialogDescription>Create the role, then choose its permissions.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-2">
                        <div className="grid gap-2">
                            <Label>Role name</Label>
                            <Input
                                placeholder="e.g. Finance Officer"
                                value={newRoleName}
                                onChange={(e) => setNewRoleName(e.target.value)}
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label>Data access</Label>
                            <Select value={newRoleAccessMode} onValueChange={setNewRoleAccessMode}>
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="Full">Full access: can change data</SelectItem>
                                    <SelectItem value="ReadOnly">Read-only: view data, no changes</SelectItem>
                                    <SelectItem value="NoData">No data: sign-in only</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsCreateDialogOpen(false)}>Cancel</Button>
                        <Button onClick={handleCreateRole} disabled={!newRoleName.trim() || isCreating}>Create role</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={isPermissionDialogOpen} onOpenChange={(open) => { setIsPermissionDialogOpen(open); if (!open) setPermissionSearch("") }}>
                <DialogContent className="flex max-h-[90vh] max-w-4xl flex-col gap-0 p-0">
                    <DialogHeader className="shrink-0 border-b p-5">
                        <DialogTitle className="flex items-center gap-2">
                            {selectedRole?.name}
                            <span className="text-sm font-normal text-muted-foreground">
                                {selectedRole?.name === "SuperAdmin" ? "has every permission" : `${selectedPermissions.length} of ${allPermissions.length} permissions`}
                            </span>
                        </DialogTitle>
                        <DialogDescription>
                            {editable
                                ? "Tick what this role may do. Changes apply the next time its users sign in."
                                : selectedRole?.name === "SuperAdmin"
                                    ? "The SuperAdmin role always keeps full access."
                                    : "View only: a Superadmin changes role permissions."}
                        </DialogDescription>
                        <Input
                            value={permissionSearch}
                            onChange={(e) => setPermissionSearch(e.target.value)}
                            placeholder="Search permissions…"
                            className="mt-2 h-9"
                        />
                    </DialogHeader>

                    <ScrollArea className="min-h-0 flex-1">
                        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 lg:grid-cols-3">
                            {Object.entries(groupedPermissions).map(([group, perms]) => {
                                const shown = q ? perms.filter(p => p.toLowerCase().includes(q)) : perms
                                if (shown.length === 0) return null
                                const granted = perms.filter(p => selectedRole?.name === "SuperAdmin" || selectedPermissions.includes(p)).length
                                const all = granted === perms.length
                                return (
                                    <div key={group} className="space-y-2 rounded-lg border p-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <h3 className="text-sm font-semibold">{group}</h3>
                                            <span className="text-[11px] tabular-nums text-muted-foreground">{granted}/{perms.length}</span>
                                        </div>
                                        {editable && (
                                            <button
                                                type="button"
                                                className="text-xs font-medium text-primary hover:underline"
                                                onClick={() => {
                                                    if (all) setSelectedPermissions(prev => prev.filter(p => !perms.includes(p)))
                                                    else setSelectedPermissions(prev => [...new Set([...prev, ...perms])])
                                                }}
                                            >
                                                {all ? "Clear all" : "Select all"}
                                            </button>
                                        )}
                                        <div className="space-y-1.5">
                                            {shown.map(perm => (
                                                <label key={perm} htmlFor={`perm-${perm}`} className={cn("flex items-start gap-2 rounded p-1", editable && "cursor-pointer hover:bg-muted/50")}>
                                                    <Checkbox
                                                        id={`perm-${perm}`}
                                                        checked={selectedRole?.name === "SuperAdmin" || selectedPermissions.includes(perm)}
                                                        onCheckedChange={() => togglePermission(perm)}
                                                        disabled={!editable}
                                                    />
                                                    <span className="grid gap-0.5 leading-none">
                                                        <span className="text-sm">{permissionLabel(perm)}</span>
                                                        <span className="font-mono text-[10px] text-muted-foreground">{perm}</span>
                                                    </span>
                                                </label>
                                            ))}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    </ScrollArea>

                    <DialogFooter className="shrink-0 border-t p-4">
                        <Button variant="outline" onClick={() => setIsPermissionDialogOpen(false)}>{editable ? "Cancel" : "Close"}</Button>
                        {editable && (
                            <Button onClick={handleSavePermissions} disabled={isSavingPermissions}>Save permissions</Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}

const ACRONYMS = new Set(["hr", "ot", "id", "api", "pf"])
const titleCase = (s: string) =>
    s
        .split(/[\s_-]+/)
        .filter(Boolean)
        .map(w => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
        .join(" ")

/** "auth.users.read" -> "Auth"; "LEAVE_APPLY" -> "Leave". */
function permissionGroup(perm: string) {
    if (perm.includes(".")) return titleCase(perm.split(".")[0])
    return titleCase(perm.split("_")[0])
}

/** "auth.users.read" -> "Users read"; "LEAVE_APPLY" -> "Apply". */
function permissionLabel(perm: string) {
    if (perm.includes(".")) {
        const rest = perm.split(".").slice(1).join(" ")
        const label = titleCase(rest)
        return label ? label[0] + label.slice(1).toLowerCase() : perm
    }
    const rest = perm.split("_").slice(1).join(" ")
    return rest ? titleCase(rest) : titleCase(perm)
}
