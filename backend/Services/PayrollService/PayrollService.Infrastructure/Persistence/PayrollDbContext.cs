using Erp.BuildingBlocks.CommonSecurity;
using Microsoft.EntityFrameworkCore;
using PayrollService.Application;
using PayrollService.Domain.Entities;

namespace PayrollService.Infrastructure.Persistence;

public sealed class PayrollDbContext(DbContextOptions<PayrollDbContext> options, ITenantContext? tenant = null) : TenantDbContext(options, tenant), IPayrollDbContext
{
    public DbSet<SalaryStructure> SalaryStructures => Set<SalaryStructure>();
    public DbSet<SalaryStructureComponent> SalaryStructureComponents => Set<SalaryStructureComponent>();
    public DbSet<EmployeeSalary> EmployeeSalaries => Set<EmployeeSalary>();
    public DbSet<SalaryIncrementRequestEntity> SalaryIncrementRequests => Set<SalaryIncrementRequestEntity>();
    public DbSet<PayrollRun> PayrollRuns => Set<PayrollRun>();
    public DbSet<EmployeePayroll> EmployeePayrolls => Set<EmployeePayroll>();
    public DbSet<PayrollEarning> PayrollEarnings => Set<PayrollEarning>();
    public DbSet<PayrollDeduction> PayrollDeductions => Set<PayrollDeduction>();
    public DbSet<SalaryAdvance> SalaryAdvances => Set<SalaryAdvance>();
    public DbSet<SalaryAdvanceInstallment> SalaryAdvanceInstallments => Set<SalaryAdvanceInstallment>();
    public DbSet<AllowanceBill> AllowanceBills => Set<AllowanceBill>();
    public DbSet<FinalSettlement> FinalSettlements => Set<FinalSettlement>();
    public DbSet<PayrollDeductionEntry> PayrollDeductionEntries => Set<PayrollDeductionEntry>();
    public DbSet<Punishment> Punishments => Set<Punishment>();
    public DbSet<PayrollPolicyTemplate> PayrollPolicyTemplates => Set<PayrollPolicyTemplate>();
    public DbSet<CompanyPayrollPolicyAssignment> CompanyPayrollPolicyAssignments => Set<CompanyPayrollPolicyAssignment>();
    public DbSet<PayrollPolicyTemplateHistory> PayrollPolicyTemplateHistory => Set<PayrollPolicyTemplateHistory>();
    public DbSet<PayrollAllowanceScale> PayrollAllowanceScales => Set<PayrollAllowanceScale>();
    public DbSet<PayrollAllowanceScaleHistory> PayrollAllowanceScaleHistory => Set<PayrollAllowanceScaleHistory>();
    public DbSet<PayrollAuditLog> PayrollAuditLogs => Set<PayrollAuditLog>();
    public DbSet<SalaryPayment> SalaryPayments => Set<SalaryPayment>();
    public DbSet<MaternityBill> MaternityBills => Set<MaternityBill>();
    public DbSet<PayrollRecordHistory> PayrollRecordHistory => Set<PayrollRecordHistory>();

    IQueryable<SalaryStructure> IPayrollDbContext.SalaryStructures => SalaryStructures;
    IQueryable<SalaryStructureComponent> IPayrollDbContext.SalaryStructureComponents => SalaryStructureComponents;
    IQueryable<PayrollPolicyTemplate> IPayrollDbContext.PayrollPolicyTemplates => PayrollPolicyTemplates;
    IQueryable<CompanyPayrollPolicyAssignment> IPayrollDbContext.CompanyPayrollPolicyAssignments => CompanyPayrollPolicyAssignments;
    IQueryable<PayrollPolicyTemplateHistory> IPayrollDbContext.PayrollPolicyTemplateHistory => PayrollPolicyTemplateHistory;
    IQueryable<PayrollAllowanceScale> IPayrollDbContext.PayrollAllowanceScales => PayrollAllowanceScales;
    IQueryable<PayrollAllowanceScaleHistory> IPayrollDbContext.PayrollAllowanceScaleHistory => PayrollAllowanceScaleHistory;
    IQueryable<EmployeeSalary> IPayrollDbContext.EmployeeSalaries => EmployeeSalaries;
    IQueryable<SalaryIncrementRequestEntity> IPayrollDbContext.SalaryIncrementRequests => SalaryIncrementRequests;
    IQueryable<PayrollRun> IPayrollDbContext.PayrollRuns => PayrollRuns;
    IQueryable<EmployeePayroll> IPayrollDbContext.EmployeePayrolls => EmployeePayrolls;
    IQueryable<PayrollEarning> IPayrollDbContext.PayrollEarnings => PayrollEarnings;
    IQueryable<PayrollDeduction> IPayrollDbContext.PayrollDeductions => PayrollDeductions;
    IQueryable<SalaryAdvance> IPayrollDbContext.SalaryAdvances => SalaryAdvances;
    IQueryable<SalaryAdvanceInstallment> IPayrollDbContext.SalaryAdvanceInstallments => SalaryAdvanceInstallments;
    IQueryable<AllowanceBill> IPayrollDbContext.AllowanceBills => AllowanceBills;
    IQueryable<FinalSettlement> IPayrollDbContext.FinalSettlements => FinalSettlements;
    IQueryable<SalaryPayment> IPayrollDbContext.SalaryPayments => SalaryPayments;
    IQueryable<MaternityBill> IPayrollDbContext.MaternityBills => MaternityBills;
    IQueryable<PayrollDeductionEntry> IPayrollDbContext.PayrollDeductionEntries => PayrollDeductionEntries;
    IQueryable<Punishment> IPayrollDbContext.Punishments => Punishments;
    IQueryable<PayrollAuditLog> IPayrollDbContext.PayrollAuditLogs => PayrollAuditLogs;

    void IPayrollDbContext.Add<TEntity>(TEntity entity) => Set<TEntity>().Add(entity);

    void IPayrollDbContext.Remove<TEntity>(TEntity entity) => Set<TEntity>().Remove(entity);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(PayrollDbContext).Assembly);
        modelBuilder.Entity<PayrollPolicyTemplate>().HasData(PayrollPolicyTemplateSeed.CreateTemplates());
        modelBuilder.Entity<PayrollAllowanceScale>().HasData(PayrollAllowanceScaleSeed.CreateScales());
        modelBuilder.Entity<SalaryAdvance>().Property(x => x.Status).IsConcurrencyToken();
        modelBuilder.Entity<AllowanceBill>().Property(x => x.Status).IsConcurrencyToken();
        modelBuilder.Entity<FinalSettlement>().Property(x => x.Status).IsConcurrencyToken();
        modelBuilder.Entity<SalaryIncrementRequestEntity>().Property(x => x.Status).IsConcurrencyToken();
        modelBuilder.Entity<PayrollRecordHistory>(e =>
        {
            e.ToTable("PayrollRecordHistory");
            e.HasKey(x => x.Id);
            e.Property(x => x.ChangeType).HasMaxLength(20);
            e.Property(x => x.Source).HasMaxLength(40);
            e.Property(x => x.ChangedFields).HasMaxLength(1000);
            e.HasIndex(x => new { x.CompanyId, x.EmployeeId, x.YearNo, x.MonthNo });
        });
        ApplyCompanyFilters(modelBuilder);
    }

    /// <summary>Fields whose changes are kept in PayrollRecordHistory.</summary>
    internal static readonly string[] HistoryFields =
    [
        nameof(EmployeePayroll.GrossSalary), nameof(EmployeePayroll.BasicSalary), nameof(EmployeePayroll.PresentDays),
        nameof(EmployeePayroll.AbsentDays), nameof(EmployeePayroll.LeaveDays), nameof(EmployeePayroll.LeaveWithoutPayDays),
        nameof(EmployeePayroll.TotalOvertimeMinutes), nameof(EmployeePayroll.OvertimeHours), nameof(EmployeePayroll.OvertimeRate),
        nameof(EmployeePayroll.OvertimeAmount), nameof(EmployeePayroll.AttendanceBonusAmount), nameof(EmployeePayroll.TotalEarnings),
        nameof(EmployeePayroll.AbsentDeduction), nameof(EmployeePayroll.LateDeduction), nameof(EmployeePayroll.OtherDeduction),
        nameof(EmployeePayroll.TotalDeduction), nameof(EmployeePayroll.NetSalary), nameof(EmployeePayroll.Status),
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
        foreach (var entry in ChangeTracker.Entries<EmployeePayroll>().ToList())
        {
            if (EntityHistory.Capture(entry, HistoryFields) is not { } change) continue;
            var p = entry.Entity;
            PayrollRecordHistory.Add(new PayrollRecordHistory
            {
                CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EmployeeId = p.EmployeeId, PayrollRunId = p.PayrollRunId,
                YearNo = p.YearNo, MonthNo = p.MonthNo, ChangeType = change.ChangeType, ChangedFields = change.ChangedFields,
                BeforeJson = change.BeforeJson, AfterJson = change.AfterJson,
                Source = change.ChangeType == "Deleted" ? "Reprocess" : tenant?.UserId is null ? "System" : "Manual",
                ChangedBy = tenant?.UserId, ChangedAt = now,
            });
        }
    }
}
