namespace PayrollService.Application;

/// <summary>
/// A month's salary is final once any payslip is Approved, Locked, Paid or Disbursed: it can't be reprocessed, and
/// the attendance and bill sheets it was built from must not change either.
/// </summary>
public static class PayrollMonthLock
{
    public static bool IsLocked(IPayrollDbContext db, Guid companyId, int year, int month) =>
        HrOps.HrOps.IsLocked(db, companyId, year, month);
}
