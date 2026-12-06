using AttendanceService.Application.Common;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Application.Features.CustomAttendance;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using AttendanceService.Infrastructure.Services;
using System.Text.Json;
using Xunit;

namespace AttendanceService.Tests;

public class CustomAttendancePlannerTests
{
    private static readonly Guid Company = Guid.NewGuid();
    private static readonly DateTime Day = new(2026, 12, 1);

    private static readonly AttendanceEmployeeProfile Employee = new(
        Guid.NewGuid(), 101, "E-101", "Test Employee", null, "Production", null, "Sewing", null, "Operator", "L-1");

    private static CustomAttendanceRequest TimeRequest() => new()
    {
        CompanyId = Company,
        FromDate = Day,
        ToDate = Day.AddDays(6),
        Category = "Training",
        Mode = "Time",
        InTime = "09:00",
        OutTime = "17:00",
        Reason = "Fire safety training"
    };

    private static ShiftEvaluationDto Eval(bool weeklyOff = false, bool holiday = false) =>
        ShiftEvaluationFallback.Create(Company, Employee.Id, Day) with { IsWeeklyOff = weeklyOff, IsHoliday = holiday };

    [Fact]
    public void Validate_parses_time_mode_request()
    {
        var spec = CustomAttendancePlanner.Validate(TimeRequest());

        Assert.Equal(CustomAttendanceCategory.Training, spec.Category);
        Assert.Equal(CustomAttendanceMode.Time, spec.Mode);
        Assert.Equal(TimeSpan.FromHours(9), spec.InTime);
        Assert.Equal(TimeSpan.FromHours(17), spec.OutTime);
        Assert.Equal("[Training] Fire safety training", spec.RemarksText);
    }

    [Theory]
    [InlineData("reason")]
    [InlineData("range")]
    [InlineData("intime")]
    [InlineData("status")]
    [InlineData("order")]
    public void Validate_rejects_bad_requests(string problem)
    {
        var request = TimeRequest();
        switch (problem)
        {
            case "reason": request.Reason = "  "; break;
            case "range": request.ToDate = Day.AddDays(CustomAttendancePlanner.MaxDays); break;
            case "intime": request.InTime = null; break;
            case "status": request.Mode = "Status"; request.Status = "Late"; break;
            case "order": request.ToDate = Day.AddDays(-1); break;
        }

        Assert.Throws<InvalidOperationException>(() => CustomAttendancePlanner.Validate(request));
    }

    [Fact]
    public void Validate_status_mode_leave_drops_times()
    {
        var request = TimeRequest();
        request.Mode = "Status";
        request.Status = "Leave";

        var spec = CustomAttendancePlanner.Validate(request);

        Assert.Equal(AttendanceStatus.Leave, spec.Status);
        Assert.Null(spec.InTime);
        Assert.Null(spec.OutTime);
    }

    [Fact]
    public void ResolveTimes_moves_out_time_to_next_day_for_night_duty()
    {
        var (inTime, outTime) = CustomAttendancePlanner.ResolveTimes(Day, TimeSpan.FromHours(20), TimeSpan.FromHours(4));

        Assert.Equal(Day.AddHours(20), inTime);
        Assert.Equal(Day.AddDays(1).AddHours(4), outTime);
    }

    [Fact]
    public void PlanDay_creates_when_no_row_exists()
    {
        var spec = CustomAttendancePlanner.Validate(TimeRequest());

        var item = CustomAttendancePlanner.PlanDay(spec, Employee, Day, Eval(), null);

        Assert.Equal(CustomAttendanceAction.Create, item.Action);
        Assert.Equal(Day.AddHours(9), item.NewInTime);
    }

    [Fact]
    public void PlanDay_skips_weekly_off_and_holiday_when_requested()
    {
        var spec = CustomAttendancePlanner.Validate(TimeRequest());

        Assert.Equal(CustomAttendanceSkipReasons.WeeklyOff,
            CustomAttendancePlanner.PlanDay(spec, Employee, Day, Eval(weeklyOff: true), null).SkipReason);
        Assert.Equal(CustomAttendanceSkipReasons.Holiday,
            CustomAttendancePlanner.PlanDay(spec, Employee, Day, Eval(holiday: true), null).SkipReason);

        var noSkip = spec with { SkipWeeklyOff = false, SkipHolidays = false };
        Assert.Equal(CustomAttendanceAction.Create,
            CustomAttendancePlanner.PlanDay(noSkip, Employee, Day, Eval(weeklyOff: true), null).Action);
    }

    [Fact]
    public void PlanDay_never_touches_locked_or_approved_rows_even_with_overwrite()
    {
        var spec = CustomAttendancePlanner.Validate(TimeRequest()) with { OverwriteExisting = true };

        var locked = new DailyAttendance { IsPayrollLocked = true, Status = AttendanceStatus.Absent };
        var approved = new DailyAttendance { IsApproved = true, Status = AttendanceStatus.Absent };

        Assert.Equal(CustomAttendanceSkipReasons.PayrollLocked,
            CustomAttendancePlanner.PlanDay(spec, Employee, Day, Eval(), locked).SkipReason);
        Assert.Equal(CustomAttendanceSkipReasons.Approved,
            CustomAttendancePlanner.PlanDay(spec, Employee, Day, Eval(), approved).SkipReason);
    }

    [Fact]
    public void PlanDay_respects_overwrite_flag_for_rows_with_punches()
    {
        var spec = CustomAttendancePlanner.Validate(TimeRequest());
        var punched = new DailyAttendance { InTime = Day.AddHours(8), Status = AttendanceStatus.Present };
        var plainAbsent = new DailyAttendance { Status = AttendanceStatus.Absent };

        Assert.Equal(CustomAttendanceSkipReasons.ExistingAttendance,
            CustomAttendancePlanner.PlanDay(spec, Employee, Day, Eval(), punched).SkipReason);
        Assert.Equal(CustomAttendanceAction.Update,
            CustomAttendancePlanner.PlanDay(spec, Employee, Day, Eval(), plainAbsent).Action);
        Assert.Equal(CustomAttendanceAction.Update,
            CustomAttendancePlanner.PlanDay(spec with { OverwriteExisting = true }, Employee, Day, Eval(), punched).Action);
    }

    [Fact]
    public void Processing_keeps_manual_status_over_computed_status()
    {
        var record = new DailyAttendance
        {
            AttendanceDate = Day,
            IsManualIn = true,
            IsManualOut = true,
            ManualStatus = AttendanceStatus.Leave
        };

        new AttendanceProcessingService().Process(record, [], Eval());

        Assert.Equal(AttendanceStatus.Leave, record.Status);
    }

    [Fact]
    public void Response_dtos_serialize_with_web_json_naming()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var row = new CustomAttendancePreviewRowDto(Guid.NewGuid(), "E-1", "N", null, null, null, Day,
            "WorkingDay", null, "Create", null, null, null, null, null, null, "Computed");
        var item = new CustomAttendanceBatchItemDto(Guid.NewGuid(), Guid.NewGuid(), "E-1", Day, Guid.NewGuid(),
            true, null, "Present");

        Assert.Contains("\"employeeGuid\"", JsonSerializer.Serialize(row, options));
        Assert.Contains("\"employeeID\"", JsonSerializer.Serialize(item, options));
    }
}
