using MediatR;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;
using PayrollService.Domain.Enums;

using Erp.BuildingBlocks.SharedKernel;

namespace PayrollService.Application.Handlers;

public sealed class ProcessPayrollHandler(
    IPayrollDbContext db,
    IPolicyResolver policyResolver,
    ISalaryStructureCalculator salaryStructureCalculator,
    IPayrollCalculationService payrollCalculationService,
    IEmployeeServiceClient employeeServiceClient,
    IAttendanceServiceClient attendanceServiceClient,
    ILeaveServiceClient leaveServiceClient,
    IIntegrationEventPublisher publisher) :
    IRequestHandler<ProcessPayrollCommand, ApiResponse<PayrollSummaryDto>>,
    IRequestHandler<ReprocessPayrollCommand, ApiResponse<PayrollSummaryDto>>
{
    public Task<ApiResponse<PayrollSummaryDto>> Handle(ProcessPayrollCommand command, CancellationToken cancellationToken) =>
        ProcessAsync(command.Request with { ForceReprocess = false }, cancellationToken);

    public Task<ApiResponse<PayrollSummaryDto>> Handle(ReprocessPayrollCommand command, CancellationToken cancellationToken) =>
        ProcessAsync(command.Request with { ForceReprocess = true }, cancellationToken);

    private async Task<ApiResponse<PayrollSummaryDto>> ProcessAsync(ProcessPayrollRequest request, CancellationToken cancellationToken)
    {
        var (startDate, endDate) = SalaryProcessingModeProfiles.MonthRange(request.YearNo, request.MonthNo);
        ResolvedPayrollPolicy resolved;
        try
        {
            resolved = await policyResolver.ResolveRequiredAsync(request.CompanyId, startDate, cancellationToken);
        }
        catch (InvalidOperationException ex)
        {
            return ApiResponse<PayrollSummaryDto>.Fail(ex.Message);
        }

        var settings = resolved.Settings;
        var template = resolved.Template;
        var companyId = request.CompanyId;
        var year = request.YearNo;
        var month = request.MonthNo;

        if (settings.UseApprovedAttendanceOnly &&
            !await attendanceServiceClient.IsMonthlyAttendanceApprovedAsync(companyId, year, month, cancellationToken))
        {
            return ApiResponse<PayrollSummaryDto>.Fail("Monthly attendance summary is not approved.");
        }

        if (!request.ForceReprocess && db.EmployeePayrolls.Any(x =>
                x.CompanyId == companyId && x.YearNo == year && x.MonthNo == month))
        {
            return ApiResponse<PayrollSummaryDto>.Fail("Payroll already processed. Use reprocess endpoint.");
        }

        // Reprocessing deletes and rebuilds the month: never do that once any payslip is approved, locked or paid.
        if (request.ForceReprocess && HrOps.HrOps.IsLocked(db, companyId, year, month))
        {
            return ApiResponse<PayrollSummaryDto>.Fail("Payroll for this month is already approved or paid, so it cannot be reprocessed.");
        }

        // ---------------------------------------------------------------------------------------------
        // Design: load every input once (one query or one bulk call each), index it by employee in a
        // hash map, then calculate in memory and save once. The previous version made ~10 round trips
        // per employee; see docs/payroll-processing-performance.md.
        // ---------------------------------------------------------------------------------------------

        // Advance installments due this month. Loaded before the reprocess reset below so the reset rows
        // (tracked, now Pending again) are deducted again: re-reading them from the database would still
        // see them as Deducted and silently drop the deduction.
        var installments = db.SalaryAdvanceInstallments
            .Where(x => x.CompanyId == companyId && x.YearNo == year && x.MonthNo == month)
            .ToList();

        var resetInstallments = request.ForceReprocess
            ? RemoveMonth(companyId, year, month, installments)
            : [];

        var pendingInstallments = installments.Where(x => x.Status == "Pending").ToLookup(x => x.EmployeeId);

        var runNo = db.PayrollRuns.Count(x => x.CompanyId == companyId && x.YearNo == year && x.MonthNo == month) + 1;
        // Fixed allowances come from the allowance scale in force for this month ("salary in last" timeline).
        var allowances = AllowanceScaleRules.ResolveAmounts(db, companyId, startDate, template);
        var snapshotJson = PolicyResolver.BuildSnapshotJson(template, resolved.Assignment, allowances);
        var run = new PayrollRun
        {
            CompanyId = companyId,
            YearNo = year,
            MonthNo = month,
            StartDate = startDate,
            EndDate = endDate,
            ProcessingMode = resolved.ProcessingModeLabel,
            AppliedPolicyCode = template.PolicyCode,
            AppliedPolicyVersion = template.Version,
            OvertimeCalculationType = settings.OvertimeCalculationType,
            FixedOvertimeRate = settings.FixedOvertimeRate,
            RunNo = runNo,
            RunStatus = "Processing",
            ProcessedBy = request.ProcessedBy,
        };
        db.Add(run);

        // Salaries in force during the period: one query, newest EffectiveFrom per employee wins.
        var salaries = db.EmployeeSalaries
            .Where(x => x.CompanyId == companyId && x.EffectiveFrom <= endDate && (!x.EffectiveTo.HasValue || x.EffectiveTo >= startDate))
            .ToList()
            .GroupBy(x => x.EmployeeId)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(s => s.EffectiveFrom).First());

        // Everyone employed during any part of the period (joined, resigned or separated mid-month included),
        // not only those whose status is Active today.
        var employees = (await employeeServiceClient.GetEmployeesEmployedBetweenAsync(companyId, startDate, endDate, cancellationToken))
            .DistinctBy(x => x.EmployeeId)
            .ToList();
        if (employees.Count == 0)
        {
            employees = salaries.Values
                .Select(x => new EmployeeSnapshot(x.EmployeeId, x.CompanyId, x.EffectiveFrom, true))
                .ToList();
        }

        // Employment window per employee; anyone outside the period is dropped (defensive: the roster is
        // already filtered by period).
        var roster = employees
            .Select(e => (Employee: e, Window: EmploymentPeriod.Resolve(e, startDate, endDate)))
            .Where(x => x.Window is not null)
            .Select(x => (x.Employee, Window: x.Window!))
            .ToList();
        run.TotalEmployees = roster.Count;

        // Attendance: one bulk request. Attendance is counted only inside the employment window: days before
        // joining / after separation are written as Absent by daily processing but are not the employee's absences.
        var attendanceByEmployee = await attendanceServiceClient.GetApprovedMonthlySummariesAsync(
            companyId, year, month,
            roster.Select(r => new AttendanceWindowRequest(
                r.Employee.EmployeeId,
                r.Window.IsPartial ? r.Window.EffectiveStart : null,
                r.Window.IsPartial ? r.Window.EffectiveEnd : null)).ToList(),
            cancellationToken);

        var encashments = settings.AllowEarnLeaveEncashment
            ? await leaveServiceClient.GetApprovedLeaveEncashmentsAsync(
                companyId, year, month, roster.Select(r => r.Employee.EmployeeId).ToList(), cancellationToken)
            : new Dictionary<Guid, decimal>();

        var deductionEntries = db.PayrollDeductionEntries
            .Where(x => x.CompanyId == companyId && x.YearNo == year && x.MonthNo == month && x.Status == "Approved")
            .ToList()
            .ToLookup(x => x.EmployeeId);

        // Approved punishments with a fine for this salary month.
        var punishmentFines = db.Punishments
            .Where(x => x.CompanyId == companyId && x.Status == "Approved" && x.FineAmount > 0 && x.DeductYear == year && x.DeductMonth == month)
            .Select(x => new { x.EmployeeId, x.FineAmount })
            .ToList()
            .GroupBy(x => x.EmployeeId)
            .ToDictionary(g => g.Key, g => g.Sum(x => x.FineAmount));

        var bills = settings.AllowTiffinBill || settings.AllowNightBill
            ? db.AllowanceBills
                .Where(x => x.CompanyId == companyId && x.Status == "Approved" &&
                            (x.AllowanceType == "TiffinBill" || x.AllowanceType == "NightBill") &&
                            x.BillDate >= startDate && x.BillDate <= endDate)
                .Select(x => new { x.EmployeeId, x.AllowanceType, x.Amount })
                .ToList()
                .GroupBy(x => (x.EmployeeId, x.AllowanceType))
                .ToDictionary(g => g.Key, g => g.Sum(x => x.Amount))
            : [];

        var policyInputs = PayrollPolicyRules.Inputs(template);
        var daysInMonth = DateTime.DaysInMonth(year, month);

        // Attendance bonus, night and holiday bill rates by designation. Night and holiday bills are paid daily
        // from the bill sheets unless the policy (Super Admin only) says to pay them in salary; then the month's
        // bill sheet amounts are added here, so a bill is paid one way only.
        var rateCard = PayrollPolicyRules.RateCard(template);
        var salaryBillTypes = new List<string>();
        if (rateCard.NightBillInSalary) salaryBillTypes.Add("Night");
        if (rateCard.HolidayBillInSalary) salaryBillTypes.Add("Holiday");
        AttendanceBillTotals billTotals;
        try
        {
            billTotals = await attendanceServiceClient.GetMonthlyBillTotalsAsync(companyId, year, month, salaryBillTypes, cancellationToken);
        }
        catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException)
        {
            return ApiResponse<PayrollSummaryDto>.Fail(ex.Message);
        }

        var sheetBills = billTotals.Totals
            .GroupBy(x => (x.EmployeeId, x.BillType))
            .ToDictionary(g => g.Key, g => g.Sum(x => x.Amount));
        var unprocessedSheets = salaryBillTypes
            .Where(t => !billTotals.ProcessedTypes.Contains(t, StringComparer.OrdinalIgnoreCase))
            .ToList();

        foreach (var (employee, window) in roster)
        {
            if (!salaries.TryGetValue(employee.EmployeeId, out var salary))
            {
                // Rare: no payroll salary record, so ask HR (one call for this employee only).
                salary = await employeeServiceClient.TryResolveHrSalaryAsync(companyId, employee.EmployeeId, startDate, endDate, cancellationToken);
            }

            if (salary is null)
            {
                run.FailedEmployees++;
                continue;
            }

            var structure = salaryStructureCalculator.Calculate(salary.GrossSalary, allowances);
            var calculationSalary = ForCalculation(salary, structure);

            attendanceByEmployee.TryGetValue(employee.EmployeeId, out var loaded);
            AttendanceSummary attendance;
            if (settings.UseApprovedAttendanceOnly)
            {
                if (loaded is null || !loaded.IsApproved)
                {
                    run.FailedEmployees++;
                    continue;
                }

                attendance = loaded;
            }
            else
            {
                attendance = loaded ?? SalaryProcessingModeProfiles.SyntheticFullMonthAttendance(
                    companyId, employee.EmployeeId, year, month, daysInMonth) with
                {
                    // No attendance recorded: assume present only on the days actually employed.
                    WorkingDays = window.PayableCalendarDays,
                    PresentDays = window.PayableCalendarDays,
                };
            }

            if (!employee.IsOtEnabled)
            {
                attendance = attendance with { OvertimeMinutes = 0, OvertimeHours = 0 };
            }

            var dueInstallments = pendingInstallments[employee.EmployeeId].ToList();
            var advanceDeduction = dueInstallments.Sum(x => x.InstallmentAmount);
            var otherDeductions = deductionEntries[employee.EmployeeId];
            var loan = otherDeductions.Where(x => x.DeductionType == "Loan").Sum(x => x.Amount);
            var tax = otherDeductions.Where(x => x.DeductionType == "Tax").Sum(x => x.Amount);
            var providentFund = otherDeductions.Where(x => x.DeductionType == "ProvidentFund").Sum(x => x.Amount);
            var other = otherDeductions.Where(x => x.DeductionType is not ("Loan" or "Tax" or "ProvidentFund" or "OT" or "Absent")).Sum(x => x.Amount);
            var otEntries = otherDeductions.Where(x => x.DeductionType == "OT").ToList();
            var absentEntries = otherDeductions.Where(x => x.DeductionType == "Absent").ToList();
            var fine = punishmentFines.GetValueOrDefault(employee.EmployeeId);
            var leaveEncashment = encashments.GetValueOrDefault(employee.EmployeeId);
            var manualTiffin = settings.AllowTiffinBill ? bills.GetValueOrDefault((employee.EmployeeId, "TiffinBill")) : 0;
            var manualNight = settings.AllowNightBill ? bills.GetValueOrDefault((employee.EmployeeId, "NightBill")) : 0;
            manualNight += sheetBills.GetValueOrDefault((employee.EmployeeId, "Night"));
            var holidayBill = sheetBills.GetValueOrDefault((employee.EmployeeId, "Holiday"));

            var calc = payrollCalculationService.Calculate(
                settings,
                calculationSalary,
                attendance,
                policyInputs with
                {
                    AttendanceBonusAmount = rateCard.AttendanceBonusFor(employee.DesignationName),
                    EarnLeaveEncashmentAmount = leaveEncashment,
                    AdvanceDeduction = advanceDeduction,
                    LoanDeduction = loan,
                    TaxDeduction = tax,
                    ProvidentFundDeduction = providentFund,
                    OtherDeduction = other,
                    PayableCalendarDays = window.PayableCalendarDays,
                    PeriodCalendarDays = window.PeriodCalendarDays,
                },
                "Monthly");

            // Manual OT-hour and absent-day deductions are priced with this employee's own OT rate and per-day salary,
            // then added to the deductions (the calculation is pure, so it runs again with the extra amount).
            var extra = ManualDeductions.Price(otEntries, absentEntries, calc);
            if (extra.Ot + extra.Absent + fine > 0)
            {
                calc = payrollCalculationService.Calculate(
                    settings,
                    calculationSalary,
                    attendance,
                    policyInputs with
                    {
                        AttendanceBonusAmount = rateCard.AttendanceBonusFor(employee.DesignationName),
                        EarnLeaveEncashmentAmount = leaveEncashment,
                        AdvanceDeduction = advanceDeduction,
                        LoanDeduction = loan,
                        TaxDeduction = tax,
                        ProvidentFundDeduction = providentFund,
                        OtherDeduction = other + extra.Ot + extra.Absent + fine,
                        PayableCalendarDays = window.PayableCalendarDays,
                        PeriodCalendarDays = window.PeriodCalendarDays,
                    },
                    "Monthly");
            }

            // Earnings lines show what was earned for the days employed (monthly rates stay on the payroll row).
            var earnedGross = PayrollCalculationService.EarnedMonthlyGross(
                settings, structure.GrossSalary,
                new PayrollCalculationInputs(PayableCalendarDays: window.PayableCalendarDays, PeriodCalendarDays: window.PeriodCalendarDays));
            var earnedStructure = ProrateStructure(structure, earnedGross);

            var payroll = new EmployeePayroll
            {
                CompanyId = companyId,
                YearNo = year,
                MonthNo = month,
                PayrollRunId = run.Id,
                EmployeeId = employee.EmployeeId,
                EmploymentStartDate = window.EffectiveStart,
                EmploymentEndDate = window.EffectiveEnd,
                PayableCalendarDays = window.PayableCalendarDays,
                EmployeeStatus = employee.Status,
                ProcessingMode = resolved.ProcessingModeLabel,
                SalaryCalculationType = "Monthly",
                OvertimeCalculationType = settings.OvertimeCalculationType,
                AppliedPolicyCode = template.PolicyCode,
                AppliedPolicyVersion = template.Version,
                AppliedPolicySnapshotJson = snapshotJson,
                GrossSalary = structure.GrossSalary,
                BasicSalary = structure.BasicSalary,
                HouseRent = structure.HouseRent,
                MedicalAllowance = structure.MedicalAllowance,
                FoodAllowance = structure.FoodAllowance,
                ConveyanceAllowance = structure.ConveyanceAllowance,
                TotalDays = calc.TotalDays,
                WorkingDays = attendance.WorkingDays,
                PresentDays = attendance.PresentDays,
                AbsentDays = attendance.AbsentDays,
                LeaveDays = attendance.LeaveDays,
                LeaveWithoutPayDays = attendance.LeaveWithoutPayDays,
                LateDays = attendance.LateDays,
                HolidayPresentDays = attendance.HolidayPresentDays,
                WeeklyOffPresentDays = attendance.WeeklyOffPresentDays,
                TotalOvertimeMinutes = attendance.OvertimeMinutes,
                OvertimeHours = calc.OvertimeHours,
                OvertimeRate = calc.OvertimeRate,
                OvertimeAmount = calc.OvertimeAmount,
                TiffinBillAmount = calc.TiffinBillAmount + manualTiffin,
                NightBillAmount = calc.NightBillAmount + manualNight,
                HolidayBillAmount = holidayBill,
                AttendanceBonusAmount = calc.AttendanceBonusAmount,
                EarnLeaveEncashmentAmount = calc.EarnLeaveEncashmentAmount,
                TotalEarnings = calc.TotalEarnings + manualTiffin + manualNight + holidayBill,
                AbsentDeduction = calc.AbsentDeduction,
                LateDeduction = calc.LateDeduction,
                AdvanceDeduction = advanceDeduction,
                LoanDeduction = loan,
                TaxDeduction = tax,
                ProvidentFundDeduction = providentFund,
                OtherDeduction = other + extra.Ot + extra.Absent + fine,
                TotalDeduction = calc.TotalDeduction,
                NetSalary = calc.NetSalary + manualTiffin + manualNight + holidayBill,
                Status = "Processed",
            };

            db.Add(payroll);
            AddEarnings(payroll, earnedStructure, calc, manualTiffin, manualNight, holidayBill);
            AddDeductions(payroll, other, extra.Ot, extra.Absent, fine);
            foreach (var installment in dueInstallments)
            {
                installment.Status = "Deducted";
                installment.PaidAmount = installment.InstallmentAmount;
                installment.EmployeePayrollId = payroll.Id;
            }

            run.ProcessedEmployees++;
        }

        run.RunStatus = run.FailedEmployees == 0 ? "Success" : run.ProcessedEmployees == 0 ? "Failed" : "Partial";
        // Advance balances follow their installments (deducted now, or returned to pending by the reprocess).
        SalaryAdvanceRules.RefreshBalances(db, installments.Concat(resetInstallments).Select(x => x.SalaryAdvanceId));
        await db.SaveChangesAsync(cancellationToken);

        if (run.ProcessedEmployees == 0)
        {
            var message = run.TotalEmployees == 0
                ? "No employees were employed by this company during this salary period."
                : $"Payroll could not process any of {run.TotalEmployees} employee(s). Assign payroll salary or configure HR salary for each employee.";
            return ApiResponse<PayrollSummaryDto>.Fail(message);
        }

        var summary = BuildSummary(companyId, year, month);
        await publisher.PublishAsync(
            new PayrollProcessedEvent(companyId, year, month, run.Id, run.ProcessedEmployees, BusinessTime.Now),
            cancellationToken);
        var processedMessage = unprocessedSheets.Count == 0
            ? "Payroll processed."
            : $"Payroll processed. Note: {string.Join(" and ", unprocessedSheets.Select(t => t.ToLowerInvariant()))} bill is paid in salary, " +
              "but no bills were processed for this month. Process that bill sheet, then reprocess salary.";
        return ApiResponse<PayrollSummaryDto>.Ok(summary, processedMessage);
    }

    /// <summary>
    /// Removes the month's payslips with their earnings and deduction lines (one query each, not three per
    /// payslip) and returns their advance installments to Pending.
    /// </summary>
    private List<SalaryAdvanceInstallment> RemoveMonth(Guid companyId, int year, int month, IReadOnlyList<SalaryAdvanceInstallment> monthInstallments)
    {
        var oldPayrolls = db.EmployeePayrolls
            .Where(x => x.CompanyId == companyId && x.YearNo == year && x.MonthNo == month)
            .ToList();
        if (oldPayrolls.Count == 0)
        {
            return [];
        }

        var oldIds = oldPayrolls.Select(x => x.Id).ToHashSet();
        var idList = oldIds.ToList();

        // Installments linked to these payslips, including any filed under another month.
        var linked = monthInstallments.Where(x => x.EmployeePayrollId is { } id && oldIds.Contains(id)).ToList();
        var linkedIds = linked.Select(x => x.Id).ToHashSet();
        linked.AddRange(db.SalaryAdvanceInstallments
            .Where(x => x.EmployeePayrollId != null && idList.Contains(x.EmployeePayrollId.Value))
            .ToList()
            .Where(x => !linkedIds.Contains(x.Id)));
        foreach (var installment in linked)
        {
            installment.Status = "Pending";
            installment.PaidAmount = 0;
            installment.EmployeePayrollId = null;
        }

        foreach (var earning in db.PayrollEarnings.Where(x => idList.Contains(x.EmployeePayrollId)).ToList())
        {
            db.Remove(earning);
        }

        foreach (var deduction in db.PayrollDeductions.Where(x => idList.Contains(x.EmployeePayrollId)).ToList())
        {
            db.Remove(deduction);
        }

        foreach (var payroll in oldPayrolls)
        {
            db.Remove(payroll);
        }

        return linked;
    }

    /// <summary>Scales each component to the earned gross; rounding leftovers go to Basic so the lines add up.</summary>
    public static SalaryStructureResult ProrateStructure(SalaryStructureResult s, decimal earnedGross)
    {
        if (s.GrossSalary <= 0 || earnedGross >= s.GrossSalary)
        {
            return s;
        }

        var factor = earnedGross / s.GrossSalary;
        decimal R(decimal v) => decimal.Round(v * factor, 2, MidpointRounding.AwayFromZero);
        var house = R(s.HouseRent);
        var medical = R(s.MedicalAllowance);
        var food = R(s.FoodAllowance);
        var conveyance = R(s.ConveyanceAllowance);
        return new SalaryStructureResult(earnedGross, earnedGross - house - medical - food - conveyance, house, medical, food, conveyance);
    }

    private static EmployeeSalary ForCalculation(EmployeeSalary source, SalaryStructureResult structure) => new()
    {
        CompanyId = source.CompanyId,
        EmployeeId = source.EmployeeId,
        SalaryCalculationType = source.SalaryCalculationType,
        GrossSalary = structure.GrossSalary,
        BasicSalary = structure.BasicSalary,
        HouseRent = structure.HouseRent,
        MedicalAllowance = structure.MedicalAllowance,
        FoodAllowance = structure.FoodAllowance,
        ConveyanceAllowance = structure.ConveyanceAllowance,
    };

    private void AddEarnings(EmployeePayroll p, SalaryStructureResult s, PayrollCalculationResult c, decimal manualTiffin, decimal manualNight, decimal holidayBill = 0)
    {
        foreach (var earning in new[]
                 {
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "Basic", EarningName = "Basic",
                         Amount = s.BasicSalary
                     },
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "HouseRent",
                         EarningName = "House Rent", Amount = s.HouseRent
                     },
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "Medical",
                         EarningName = "Medical", Amount = s.MedicalAllowance
                     },
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "Conveyance",
                         EarningName = "Conveyance", Amount = s.ConveyanceAllowance
                     },
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "Food", EarningName = "Food",
                         Amount = s.FoodAllowance
                     },
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "Overtime",
                         EarningName = "Overtime", Amount = c.OvertimeAmount
                     },
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "TiffinBill",
                         EarningName = "Tiffin Bill", Amount = c.TiffinBillAmount + manualTiffin
                     },
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "NightBill",
                         EarningName = "Night Bill", Amount = c.NightBillAmount + manualNight
                     },
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "HolidayBill",
                         EarningName = "Holiday Bill", Amount = holidayBill
                     },
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "AttendanceBonus",
                         EarningName = "Attendance Bonus", Amount = c.AttendanceBonusAmount
                     },
                     new PayrollEarning
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, EarningCode = "EarnLeaveEncashment",
                         EarningName = "Earn Leave Encashment", Amount = c.EarnLeaveEncashmentAmount
                     },
                 }.Where(x => x.Amount > 0))
        {
            db.Add(earning);
        }
    }

    private void AddDeductions(EmployeePayroll p, decimal other, decimal otDeduction, decimal manualAbsent, decimal punishment)
    {
        foreach (var deduction in new[]
                 {
                     new PayrollDeduction
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, DeductionCode = "Absent",
                         DeductionName = "Absent", Amount = p.AbsentDeduction
                     },
                     new PayrollDeduction
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, DeductionCode = "Late",
                         DeductionName = "Late", Amount = p.LateDeduction
                     },
                     new PayrollDeduction
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, DeductionCode = "Advance",
                         DeductionName = "Advance", Amount = p.AdvanceDeduction
                     },
                     new PayrollDeduction
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, DeductionCode = "Loan",
                         DeductionName = "Loan", Amount = p.LoanDeduction
                     },
                     new PayrollDeduction
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, DeductionCode = "Tax",
                         DeductionName = "Tax", Amount = p.TaxDeduction
                     },
                     new PayrollDeduction
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, DeductionCode = "ProvidentFund",
                         DeductionName = "Provident Fund", Amount = p.ProvidentFundDeduction
                     },
                     new PayrollDeduction
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, DeductionCode = "Other",
                         DeductionName = "Other", Amount = other
                     },
                     new PayrollDeduction
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, DeductionCode = "OTDeduction",
                         DeductionName = "OT Deduction", Amount = otDeduction, IsManual = true
                     },
                     new PayrollDeduction
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, DeductionCode = "AbsentManual",
                         DeductionName = "Absent (manual)", Amount = manualAbsent, IsManual = true
                     },
                     new PayrollDeduction
                     {
                         CompanyId = p.CompanyId, EmployeePayrollId = p.Id, DeductionCode = "Punishment",
                         DeductionName = "Punishment Fine", Amount = punishment, IsManual = true
                     },
                 }.Where(x => x.Amount > 0))
        {
            db.Add(deduction);
        }
    }

    private PayrollSummaryDto BuildSummary(Guid companyId, int yearNo, int monthNo)
    {
        // Only the four totals are needed: read those columns, not whole payslip entities.
        var rows = db.EmployeePayrolls
            .Where(x => x.CompanyId == companyId && x.YearNo == yearNo && x.MonthNo == monthNo)
            .Select(x => new { x.GrossSalary, x.TotalEarnings, x.TotalDeduction, x.NetSalary })
            .ToList();
        return new PayrollSummaryDto(
            companyId,
            yearNo,
            monthNo,
            rows.Count,
            rows.Sum(x => x.GrossSalary),
            rows.Sum(x => x.TotalEarnings),
            rows.Sum(x => x.TotalDeduction),
            rows.Sum(x => x.NetSalary),
            rows.Count > 0 ? "Processed" : "Open");
    }
}
