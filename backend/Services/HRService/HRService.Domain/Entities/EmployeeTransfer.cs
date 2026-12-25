namespace HRService.Domain.Entities;

public sealed class EmployeeTransfer
{
    public Guid Id { get; set; }

    public Guid EmployeeId { get; set; }

    public Employee Employee { get; set; } = null!;

    public Guid? FromDepartmentId { get; set; }

    public Guid? ToDepartmentId { get; set; }

    // Transfers recorded before these fields existed have only the departments.
    public Guid? FromSectionId { get; set; }
    public Guid? ToSectionId { get; set; }
    public Guid? FromDesignationId { get; set; }
    public Guid? ToDesignationId { get; set; }
    public Guid? FromGradeId { get; set; }
    public Guid? ToGradeId { get; set; }
    public Guid? FromSupervisorId { get; set; }
    public Guid? ToSupervisorId { get; set; }
    public string? FromWorkLocation { get; set; }
    public string? ToWorkLocation { get; set; }

    public void SetPlacements(EmployeeJobInfo? from, EmployeeJobInfo to)
    {
        (FromDepartmentId, ToDepartmentId) = (from?.DepartmentId, to.DepartmentId);
        (FromSectionId, ToSectionId) = (from?.SectionId, to.SectionId);
        (FromDesignationId, ToDesignationId) = (from?.DesignationId, to.DesignationId);
        (FromGradeId, ToGradeId) = (from?.GradeId, to.GradeId);
        (FromSupervisorId, ToSupervisorId) = (from?.SupervisorId, to.SupervisorId);
        (FromWorkLocation, ToWorkLocation) = (from?.WorkLocation, to.WorkLocation);
    }

    public DateTime EffectiveDate { get; set; }

    public string? Reason { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    public Guid? CreatedBy { get; set; }

    public DateTimeOffset? UpdatedAt { get; set; }

    public Guid? UpdatedBy { get; set; }

    public bool IsDeleted { get; set; }

    public DateTimeOffset? DeletedAt { get; set; }

    public Guid? DeletedBy { get; set; }
}
