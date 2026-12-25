using Erp.BuildingBlocks.CommonSecurity;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Infrastructure.Persistence;

public class AttendanceDbContext : TenantDbContext, IAttendanceDbContext
{
    private readonly ITenantContext? _tenant;

    public AttendanceDbContext(DbContextOptions<AttendanceDbContext> options, ITenantContext? tenant = null) : base(options, tenant)
    {
        _tenant = tenant;
    }

    public DbSet<DailyAttendance> DailyAttendances => Set<DailyAttendance>();
    public DbSet<DeviceLog> DeviceLogs => Set<DeviceLog>();
    public DbSet<AttendanceProcessBatch> AttendanceProcessBatches => Set<AttendanceProcessBatch>();
    public DbSet<AttendanceProcessError> AttendanceProcessErrors => Set<AttendanceProcessError>();
    public DbSet<AttendanceBillRecord> AttendanceBillRecords => Set<AttendanceBillRecord>();
    public DbSet<AttendanceBillSheetRun> AttendanceBillSheetRuns => Set<AttendanceBillSheetRun>();
    public DbSet<AttendanceBillSetting> AttendanceBillSettings => Set<AttendanceBillSetting>();
    public DbSet<ExtraOtEntry> ExtraOtEntries => Set<ExtraOtEntry>();
    public DbSet<RosterAssignment> RosterAssignments => Set<RosterAssignment>();
    public DbSet<EarlyDepartureApproval> EarlyDepartureApprovals => Set<EarlyDepartureApproval>();
    public DbSet<AbsenceLetter> AbsenceLetters => Set<AbsenceLetter>();
    public DbSet<AttendanceRecordHistory> AttendanceRecordHistory => Set<AttendanceRecordHistory>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<DailyAttendance>(entity =>
        {
            entity.Property(e => e.EmployeeId).HasColumnName("HrEmployeeId");
            entity.Property(e => e.PunchNumber).IsRequired();
            entity.Property(e => e.EmployeeID).HasMaxLength(32).IsRequired();
            entity.HasIndex(e => new { e.CompanyId, e.EmployeeId, e.AttendanceDate }).IsUnique();
            entity.HasIndex(e => new { e.CompanyId, e.PunchNumber, e.AttendanceDate });
            // Company-wide date ranges (salary processing, month approval, dashboards) without scanning history.
            entity.HasIndex(e => new { e.CompanyId, e.AttendanceDate })
                .IncludeProperties(e => new { e.EmployeeId, e.Status, e.DayType, e.OvertimeMinutes, e.LateMinutes, e.IsApproved });
            entity.HasIndex(e => e.InPunchId);
            entity.HasIndex(e => e.OutPunchId);
        });

        modelBuilder.Entity<DeviceLog>(entity =>
        {
            entity.Property(e => e.EmployeeId).HasColumnName("HrEmployeeId");
            entity.Property(e => e.EmployeeID).HasMaxLength(32).IsRequired();
            entity.Property(e => e.PunchNumber).IsRequired();
            entity.Property(e => e.DeviceSerial).HasMaxLength(450);
            entity.HasIndex(e => new { e.CompanyId, e.PunchNumber, e.PunchTime, e.DeviceSerial })
                .IsUnique()
                .HasFilter("[DeviceSerial] IS NOT NULL");
        });

        modelBuilder.Entity<AttendanceProcessBatch>(entity =>
        {
            entity.HasIndex(e => new { e.CompanyId, e.StartedAt });
        });

        modelBuilder.Entity<AttendanceProcessError>(entity =>
        {
            entity.HasIndex(e => new { e.BatchId, e.AttendanceDate });
        });

        modelBuilder.Entity<AttendanceBillRecord>(entity =>
        {
            entity.ToTable("AttendanceBillRecords");
            entity.HasIndex(e => new { e.CompanyId, e.BillType, e.BillDate });
            entity.HasIndex(e => new { e.CompanyId, e.EmployeeId, e.BillType, e.BillDate }).IsUnique();
            entity.Property(e => e.EmployeeId).HasColumnName("HrEmployeeId");
            entity.Property(e => e.Amount).HasPrecision(18, 2);
        });
        modelBuilder.Entity<AttendanceBillSheetRun>(entity =>
        {
            entity.ToTable("AttendanceBillSheetRuns");
            entity.Property(e => e.BillType).HasMaxLength(20);
            entity.HasIndex(e => new { e.CompanyId, e.BillType, e.FromDate, e.ToDate });
        });
        modelBuilder.Entity<AttendanceBillSetting>(entity =>
        {
            entity.ToTable("AttendanceBillSettings");
            entity.HasKey(e => e.CompanyId);
            entity.Property(e => e.CompanyId).ValueGeneratedNever();
            entity.Property(e => e.UpdatedBy).HasMaxLength(200);
        });
        modelBuilder.Entity<ExtraOtEntry>(entity =>
        {
            entity.ToTable("ExtraOtEntries");
            entity.Property(e => e.EmployeeId).HasColumnName("HrEmployeeId");
            entity.Property(e => e.EmployeeID).HasMaxLength(32);
            entity.Property(e => e.Reason).HasMaxLength(500);
            entity.Property(e => e.ApprovedBy).HasMaxLength(200);
            entity.HasIndex(e => new { e.CompanyId, e.WorkDate });
            entity.HasIndex(e => new { e.CompanyId, e.EmployeeId, e.WorkDate })
                .IsUnique()
                .HasFilter("[IsDeleted] = 0");
            entity.HasQueryFilter(e => !e.IsDeleted);
        });

        modelBuilder.Entity<RosterAssignment>(entity =>
        {
            entity.ToTable("RosterAssignments");
            entity.Property(e => e.EmployeeId).HasColumnName("HrEmployeeId");
            entity.Property(e => e.ShiftName).HasMaxLength(100);
            entity.HasIndex(e => new { e.CompanyId, e.EmployeeId, e.RosterDate }).IsUnique();
            entity.HasIndex(e => new { e.CompanyId, e.RosterDate });
        });

        modelBuilder.Entity<EarlyDepartureApproval>(entity =>
        {
            entity.ToTable("EarlyDepartureApprovals");
            entity.Property(e => e.EmployeeId).HasColumnName("HrEmployeeId");
            entity.Property(e => e.Reason).HasMaxLength(500);
            entity.HasIndex(e => new { e.CompanyId, e.DailyAttendanceId }).IsUnique();
            entity.HasIndex(e => new { e.CompanyId, e.AttendanceDate });
        });

        modelBuilder.Entity<AbsenceLetter>(entity =>
        {
            entity.ToTable("AbsenceLetters");
            entity.Property(e => e.EmployeeId).HasColumnName("HrEmployeeId");
            entity.Property(e => e.Remarks).HasMaxLength(500);
            entity.HasIndex(e => new { e.CompanyId, e.EmployeeId, e.LastPresentDate, e.Stage }).IsUnique();
        });

        modelBuilder.Entity<AttendanceRecordHistory>(entity =>
        {
            entity.ToTable("AttendanceRecordHistory");
            entity.HasKey(e => e.Id);
            entity.Property(e => e.EmployeeId).HasColumnName("HrEmployeeId");
            entity.Property(e => e.ChangeType).HasMaxLength(20);
            entity.Property(e => e.Source).HasMaxLength(40);
            entity.Property(e => e.ChangedFields).HasMaxLength(1000);
            entity.Property(e => e.Reason).HasMaxLength(500);
            entity.HasIndex(e => new { e.CompanyId, e.EmployeeId, e.AttendanceDate });
            entity.HasIndex(e => e.DailyAttendanceId);
        });

        ApplyCompanyFilters(modelBuilder);
    }

    /// <summary>Fields whose changes are kept in AttendanceRecordHistory.</summary>
    internal static readonly string[] HistoryFields =
    [
        nameof(DailyAttendance.InTime), nameof(DailyAttendance.OutTime), nameof(DailyAttendance.Status), nameof(DailyAttendance.DayType),
        nameof(DailyAttendance.ShiftId), nameof(DailyAttendance.ShiftName), nameof(DailyAttendance.LateMinutes),
        nameof(DailyAttendance.EarlyOutMinutes), nameof(DailyAttendance.WorkingMinutes), nameof(DailyAttendance.BreakMinutes),
        nameof(DailyAttendance.OvertimeMinutes), nameof(DailyAttendance.IsManualIn), nameof(DailyAttendance.IsManualOut),
        nameof(DailyAttendance.IsManualAdjusted), nameof(DailyAttendance.Remarks), nameof(DailyAttendance.IsApproved),
    ];

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        CaptureHistory();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        CaptureHistory();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    private void CaptureHistory()
    {
        ChangeTracker.DetectChanges();
        var now = Erp.BuildingBlocks.SharedKernel.BusinessTime.Now;
        foreach (var entry in ChangeTracker.Entries<DailyAttendance>().ToList())
        {
            if (EntityHistory.Capture(entry, HistoryFields) is not { } change) continue;
            var a = entry.Entity;
            var manual = a.IsManualIn || a.IsManualOut || a.IsManualAdjusted;
            AttendanceRecordHistory.Add(new AttendanceRecordHistory
            {
                CompanyId = a.CompanyId, DailyAttendanceId = a.Id, EmployeeId = a.EmployeeId, AttendanceDate = a.AttendanceDate,
                ChangeType = change.ChangeType, ChangedFields = change.ChangedFields, BeforeJson = change.BeforeJson, AfterJson = change.AfterJson,
                Source = _tenant?.UserId is null ? "System" : manual ? "Manual" : "Processing",
                Reason = string.IsNullOrWhiteSpace(a.Remarks) ? null : a.Remarks.Length > 500 ? a.Remarks[..500] : a.Remarks,
                ChangedBy = _tenant?.UserId, ChangedAt = now,
            });
        }
    }

    public override Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        return base.SaveChangesAsync(cancellationToken);
    }
}
