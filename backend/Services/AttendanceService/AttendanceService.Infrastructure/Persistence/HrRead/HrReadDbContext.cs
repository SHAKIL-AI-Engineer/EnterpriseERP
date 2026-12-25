using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Infrastructure.Persistence.HrRead;

public sealed class HrReadDbContext(DbContextOptions<HrReadDbContext> options) : DbContext(options)
{
    public DbSet<HrEmployeeEntity> Employees => Set<HrEmployeeEntity>();
    public DbSet<HrEmployeeJobInfoEntity> EmployeeJobInfos => Set<HrEmployeeJobInfoEntity>();
    public DbSet<HrDepartmentEntity> Departments => Set<HrDepartmentEntity>();
    public DbSet<HrGradeEntity> Grades => Set<HrGradeEntity>();
    public DbSet<HrDesignationEntity> Designations => Set<HrDesignationEntity>();
    public DbSet<HrEmployeeSalaryInfoEntity> EmployeeSalaryInfos => Set<HrEmployeeSalaryInfoEntity>();
    public DbSet<HrEmployeeSeparationEntity> EmployeeSeparations => Set<HrEmployeeSeparationEntity>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<HrEmployeeEntity>(entity =>
        {
            entity.ToTable("Employees");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.PunchNumber).HasColumnName("PunchNumber");
            entity.Property(x => x.EmployeeID).HasColumnName("EmployeeID").HasMaxLength(32);
            entity.Property(x => x.FullName).HasColumnName("FullName").HasMaxLength(256);
            entity.Property(x => x.IsOtEnabled).HasColumnName("IsOtEnabled").HasDefaultValue(true);
            entity.Property(x => x.Status).HasColumnName("Status");
            entity.Property(x => x.JoinDate).HasColumnName("JoinDate");
        });

        modelBuilder.Entity<HrEmployeeJobInfoEntity>(entity =>
        {
            entity.ToTable("EmployeeJobInfos");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.WorkLocation).HasMaxLength(256);
            entity.Property(x => x.GroupId);
        });

        modelBuilder.Entity<HrDepartmentEntity>(entity =>
        {
            entity.ToTable("Departments");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Name).HasMaxLength(256);
        });

        modelBuilder.Entity<HrGradeEntity>(entity =>
        {
            entity.ToTable("Grades");
            entity.HasKey(x => x.Id);
        });

        modelBuilder.Entity<HrDesignationEntity>(entity =>
        {
            entity.ToTable("Designations");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Name).HasMaxLength(256);
        });

        modelBuilder.Entity<HrEmployeeSeparationEntity>(entity =>
        {
            entity.ToTable("EmployeeSeparations");
            entity.HasKey(x => x.Id);
        });

        modelBuilder.Entity<HrEmployeeSalaryInfoEntity>(entity =>
        {
            entity.ToTable("EmployeeSalaryInfos");
            entity.HasKey(x => x.Id);
        });
    }
}
