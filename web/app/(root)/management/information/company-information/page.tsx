"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
    DataTable
} from "@/components/data-table"
import { Badge } from "@/components/ui/badge"
import { IconBuilding, IconCircleCheckFilled, IconEye, IconLoader } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet"
import { type ColumnDef } from "@tanstack/react-table"
import { companyService, Company } from "@/lib/services/company"
import { toBanglaBijoy } from "@/lib/bangla"
import { toast } from "sonner"
import { getPublicApiOrigin } from "@/lib/api-base"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Skeleton } from "@/components/ui/skeleton"

function resolveAssetUrl(path?: string | null) {
    if (!path) return null
    return path.startsWith("http") ? path : `${getPublicApiOrigin()}${path}`
}

const companyColumns: ColumnDef<Company>[] = [
    {
        id: "sl",
        header: "SL",
        cell: ({ row }) => <div className="text-center font-medium">{row.index + 1}</div>,
        size: 40,
    },
    {
        accessorKey: "logoPath",
        header: "Logo",
        cell: ({ row }) => row.original.logoPath ? (
            <img
                src={
                    row.original.logoPath.startsWith("http")
                        ? row.original.logoPath
                        : `${getPublicApiOrigin()}${row.original.logoPath}`
                }
                alt="Logo"
                className="size-10 object-contain rounded border"
            />
        ) : (
            <div className="size-10 bg-muted flex items-center justify-center rounded border">
                <IconBuilding className="size-5 text-muted-foreground" />
            </div>
        ),
    },
    {
        accessorKey: "registrationNo",
        header: "Company No.",
        cell: ({ row }) => (
            <span className="font-mono text-xs font-semibold">
                {row.original.registrationNo || "—"}
            </span>
        ),
    },
    {
        accessorKey: "companyNameEn",
        header: "Company Name",
        cell: ({ row }) => <span className="font-medium">{row.original.companyNameEn}</span>,
    },
    {
        accessorKey: "industry",
        header: "Industry",
        cell: ({ row }) => (
            <Badge variant="outline" className="text-muted-foreground px-1.5 font-normal">
                {row.original.industry || "—"}
            </Badge>
        ),
    },
    {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
            <Badge variant="outline" className="flex items-center gap-1.5 w-fit font-normal capitalize">
                {row.original.status === "Active" ? (
                    <IconCircleCheckFilled className="size-3.5 text-green-500" />
                ) : (
                    <IconLoader className="size-3.5 text-muted-foreground animate-spin-slow" />
                )}
                {row.original.status}
            </Badge>
        ),
    },
]

export default function CompanyInformationPage() {
    const router = useRouter()
    const [companies, setCompanies] = React.useState<Company[]>([])
    const [isLoading, setIsLoading] = React.useState(true)
    const [viewCompany, setViewCompany] = React.useState<Company | null>(null)
    const [viewDetails, setViewDetails] = React.useState<Company | null>(null)
    const [isViewLoading, setIsViewLoading] = React.useState(false)

    const fetchCompanies = React.useCallback(async () => {
        try {
            setIsLoading(true)
            const data = await companyService.getAll()
            setCompanies(data)
        } catch (error) {
            console.error(error)
            toast.error("Failed to fetch companies")
        } finally {
            setIsLoading(false)
        }
    }, [])

    React.useEffect(() => {
        fetchCompanies()
    }, [fetchCompanies])

    const handleView = React.useCallback(async (company: Company) => {
        setViewCompany(company)
        setViewDetails(null)
        setIsViewLoading(true)
        try {
            const details = await companyService.getById(company.entityId)
            setViewDetails(details)
        } catch (error) {
            console.error(error)
            toast.error("Failed to load company details")
        } finally {
            setIsViewLoading(false)
        }
    }, [])

    const handleCloseView = React.useCallback(() => {
        setViewCompany(null)
        setViewDetails(null)
    }, [])

    const handleEdit = (company: Company) => {
        router.push(`/management/information/company-information/edit/${company.entityId}`)
    }

    const handleDelete = async (company: Company) => {
        try {
            await companyService.delete(company.entityId)
            toast.success("Company deleted successfully")
            fetchCompanies()
        } catch (error: any) {
            console.error(error)
            const data = error.response?.data
            const errorMessage = data?.message || "Failed to delete company"
            toast.error(errorMessage, {
                description: data?.details
            })
        }
    }

    return (
        <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
            <div className="flex items-center gap-2 px-4 lg:px-6">
                <IconBuilding className="size-6 text-primary" />
                <h1 className="text-2xl font-bold tracking-tight">Company Information</h1>
            </div>

            <DataTable
                data={companies}
                columns={[
                    ...companyColumns,
                    {
                        id: "view",
                        header: () => <span className="sr-only">View</span>,
                        cell: ({ row }) => (
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => handleView(row.original)}
                                data-no-row-click="true"
                            >
                                <IconEye className="size-4" />
                            </Button>
                        ),
                    },
                ]}
                showTabs={false}
                showColumnCustomizer={false}
                isLoading={isLoading}
                enableSelection={true}
                enableDrag={true}
                addLabel="Add New"
                onAddClick={() => router.push("/management/information/company-information/create")}
                onEditClick={handleEdit}
                onDelete={handleDelete}
            />

            <Sheet open={!!viewCompany} onOpenChange={(open) => !open && handleCloseView()}>
                <SheetContent className="overflow-y-auto sm:max-w-xl">
                    <SheetHeader>
                        <SheetTitle className="flex items-center gap-2">
                            <IconBuilding className="size-5 text-primary" />
                            {viewDetails?.companyNameEn || viewCompany?.companyNameEn}
                        </SheetTitle>
                        <SheetDescription>
                            {viewDetails?.tradeLicenseNo
                                ? `Trade License: ${viewDetails.tradeLicenseNo}`
                                : "Company profile and registration details"}
                        </SheetDescription>
                    </SheetHeader>

                    {isViewLoading ? (
                        <div className="mt-6 space-y-6">
                            {Array.from({ length: 3 }).map((_, section) => (
                                <div key={section} className="space-y-3">
                                    <Skeleton className="h-3 w-24" />
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                        {Array.from({ length: 4 }).map((_, item) => (
                                            <div key={item} className="space-y-1.5">
                                                <Skeleton className="h-2.5 w-16" />
                                                <Skeleton className="h-4 w-32" />
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        (() => {
                            const company = viewDetails ?? viewCompany
                            if (!company) return null
                            const logoUrl = resolveAssetUrl(company.logoPath)
                            const signatureUrl = resolveAssetUrl(company.authorizeSignaturePath)
                            return (
                                <div className="mt-6 space-y-6">
                                    <div className="flex items-center gap-4 rounded-xl border bg-muted/30 p-4">
                                        {logoUrl ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={logoUrl}
                                                alt={`${company.companyNameEn} logo`}
                                                className="size-16 rounded-lg border bg-background object-contain p-1"
                                            />
                                        ) : (
                                            <div className="flex size-16 items-center justify-center rounded-lg border bg-background">
                                                <IconBuilding className="size-7 text-muted-foreground" />
                                            </div>
                                        )}
                                        <div className="space-y-1">
                                            <p className="text-sm font-semibold">{company.companyNameEn}</p>
                                            <Badge variant="outline" className="flex w-fit items-center gap-1.5 font-normal capitalize">
                                                {company.status === "Active" ? (
                                                    <IconCircleCheckFilled className="size-3.5 text-green-500" />
                                                ) : (
                                                    <IconLoader className="size-3.5 text-muted-foreground animate-spin-slow" />
                                                )}
                                                {company.status || "—"}
                                            </Badge>
                                        </div>
                                    </div>

                                    <DetailSection title="Basic Information">
                                        <DetailField label="Name (English)" value={company.companyNameEn} />
                                        <DetailField label="Name (Bangla)" value={toBanglaBijoy(company.companyNameBn)} valueClassName="font-sutonny" />
                                        <DetailField label="Industry" value={company.industry} />
                                        <DetailField label="Founded Year" value={company.founded} />
                                        <DetailField label="Website" value={company.website} />
                                        <DetailField label="Status" value={company.status} />
                                    </DetailSection>

                                    <DetailSection title="Registration & Tax">
                                        <DetailField label="Trade License No." value={company.tradeLicenseNo || company.registrationNo} />
                                        <DetailField label="BIN" value={company.bin} />
                                        <DetailField label="TIN" value={company.tin} />
                                        <DetailField
                                            label="Record Created"
                                            value={
                                                company.createdAt
                                                    ? new Date(company.createdAt).toLocaleString()
                                                    : undefined
                                            }
                                        />
                                    </DetailSection>

                                    <DetailSection title="Contact">
                                        <DetailField label="Phone" value={company.phoneNumber} />
                                        <DetailField label="Email" value={company.email} />
                                    </DetailSection>

                                    <DetailSection title="Address">
                                        <DetailField label="Address (English)" value={company.addressEn} className="sm:col-span-2" />
                                        <DetailField label="Address (Bangla)" value={toBanglaBijoy(company.addressBn)} valueClassName="font-sutonny" className="sm:col-span-2" />
                                    </DetailSection>

                                    {signatureUrl && (
                                        <div className="space-y-2">
                                            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                                                Authorized Signature
                                            </p>
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src={signatureUrl}
                                                alt="Authorized signature"
                                                className="h-16 rounded-lg border bg-background object-contain p-1"
                                            />
                                        </div>
                                    )}
                                </div>
                            )
                        })()
                    )}

                    {!isViewLoading && (viewDetails ?? viewCompany) && (
                        <div className="mt-6 flex gap-2">
                            <Button
                                variant="outline"
                                onClick={() => {
                                    const company = viewDetails ?? viewCompany
                                    if (!company) return
                                    handleEdit(company)
                                    handleCloseView()
                                }}
                            >
                                Edit
                            </Button>
                        </div>
                    )}
                </SheetContent>
            </Sheet>
        </div>
    )
}

function DetailSection({
    title,
    children,
}: {
    title: string
    children: React.ReactNode
}) {
    return (
        <div className="space-y-3">
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                {title}
            </p>
            <div className="grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                {children}
            </div>
        </div>
    )
}

function DetailField({
    label,
    value,
    className,
    valueClassName,
}: {
    label: string
    value?: string | number | null
    className?: string
    valueClassName?: string
}) {
    const hasValue =
        value !== undefined && value !== null && String(value).trim() !== ""
    return (
        <div className={className}>
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                {label}
            </p>
            <p className={valueClassName ? `mt-0.5 break-words font-medium text-foreground ${valueClassName}` : "mt-0.5 break-words font-medium text-foreground"}>
                {hasValue ? value : "—"}
            </p>
        </div>
    )
}
