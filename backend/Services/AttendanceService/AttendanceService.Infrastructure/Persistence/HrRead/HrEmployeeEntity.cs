namespace AttendanceService.Infrastructure.Persistence.HrRead;

public sealed class HrEmployeeEntity
{
    public Guid Id { get; set; }
    public Guid CompanyId { get; set; }
    public int PunchNumber { get; set; }
    public string EmployeeID { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public bool IsOtEnabled { get; set; }
    public bool IsDeleted { get; set; }
    public string Status { get; set; } = "Active";
    public DateTime JoinDate { get; set; }
}

/// <summary>Read-only view of HR's EmployeeSeparations.</summary>
public sealed class HrEmployeeSeparationEntity
{
    public Guid Id { get; set; }
    public Guid CompanyId { get; set; }
    public Guid EmployeeId { get; set; }
    public DateTime LastWorkingDate { get; set; }
    public string Status { get; set; } = string.Empty;
    public bool IsDeleted { get; set; }
}

public sealed class HrEmployeeJobInfoEntity
{
    public Guid Id { get; set; }
    public Guid EmployeeId { get; set; }
    public Guid CompanyId { get; set; }
    public Guid? DepartmentId { get; set; }
    public Guid? SectionId { get; set; }
    public Guid? DesignationId { get; set; }
    public Guid? GradeId { get; set; }
    public Guid? GroupId { get; set; }
    public string? WorkLocation { get; set; }
    public bool IsCurrent { get; set; }
}

public sealed class HrDepartmentEntity
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public bool IsDeleted { get; set; }
}

public sealed class HrGradeEntity
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
}

public sealed class HrDesignationEntity
{
    public Guid Id { get; set; }
    public Guid? GradeId { get; set; }
    public string Name { get; set; } = string.Empty;
    public bool IsDeleted { get; set; }
}

/// <summary>Read-only view of HR's current salary row (table EmployeeSalaryInfos).</summary>
public sealed class HrEmployeeSalaryInfoEntity
{
    public Guid Id { get; set; }
    public Guid EmployeeId { get; set; }
    public Guid CompanyId { get; set; }
    public decimal BasicSalary { get; set; }
    public decimal GrossSalary { get; set; }
    public bool IsCurrent { get; set; }
}
