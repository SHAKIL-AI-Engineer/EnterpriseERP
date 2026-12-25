using System.Globalization;
using System.Text.RegularExpressions;
using AttendanceService.Application.DTOs;
using Erp.BuildingBlocks.ReportExport;

namespace AttendanceService.Api.Export;

/// <summary>
/// Daily Activity (daily attendance) export, printed A4 portrait. Excel has one tab per grouping
/// (department, section, designation, line); the PDF prints the department grouping.
/// </summary>
internal static partial class DailyAttendanceReportExportBuilder
{
    // Short headers keep nine columns readable on a portrait page.
    private static readonly string[] DetailColumns =
    [
        "SL", "ID", "Name", "Designation", "Shift", "In", "Out", "Status", "OT"
    ];

    public static ReportExportRequestDto BuildExcelWorkbook(
        string baseTitle,
        IReadOnlyList<DailyReportRowDto> rows,
        IReadOnlyDictionary<string, string>? meta)
    {
        var ordered = Order(rows);

        return ReportExportMapper.BuildWorkbook(
            baseTitle,
            "Excel",
            [
                BuildSheet("Department", $"{baseTitle} — By Department", "DBEAFE", ordered, GroupByDepartment),
                BuildSheet("Section", $"{baseTitle} — By Section", "D1FAE5", ordered, GroupBySection),
                BuildSheet("Designation", $"{baseTitle} — By Designation", "FEF3C7", ordered, GroupByDesignation),
                BuildSheet("Line", $"{baseTitle} — By Line", "EDE9FE", ordered, GroupByLine),
            ],
            WithLayout(meta, ordered));
    }

    public static ReportExportRequestDto BuildPdf(
        string title,
        IReadOnlyList<DailyReportRowDto> rows,
        IReadOnlyDictionary<string, string>? meta)
    {
        var ordered = Order(rows);
        return ReportExportMapper.BuildWorkbook(
            title,
            "PDF",
            [BuildSheet("Department", title, "DBEAFE", ordered, GroupByDepartment)],
            WithLayout(meta, ordered));
    }

    private static List<DailyReportRowDto> Order(IReadOnlyList<DailyReportRowDto> rows) =>
        rows.OrderBy(r => r.EmployeeName, StringComparer.OrdinalIgnoreCase).ThenBy(r => r.EmployeeId).ToList();

    private static Dictionary<string, string> WithLayout(IReadOnlyDictionary<string, string>? meta, IReadOnlyList<DailyReportRowDto> rows)
    {
        var result = meta is null ? new Dictionary<string, string>() : new Dictionary<string, string>(meta);
        result["Orientation"] = "Portrait";
        result["TotalColumns"] = "OT";
        result["Summary"] = BuildSummary(rows);
        return result;
    }

    /// <summary>Head counts by status, e.g. "Total 250  •  Present 230  •  Absent 10  •  Late 6  •  OT 123.5 h".</summary>
    internal static string BuildSummary(IReadOnlyList<DailyReportRowDto> rows)
    {
        int Count(Func<string, bool> match) => rows.Count(r => match(Normalize(r.Status)));

        var parts = new List<string> { $"Total {rows.Count:N0}" };
        void Add(string label, int count)
        {
            if (count > 0) parts.Add($"{label} {count:N0}");
        }

        Add("Present", Count(s => s.Contains("present")));
        Add("Late", Count(s => s.StartsWith("late")));
        Add("Absent", Count(s => s.StartsWith("absent")));
        Add("Leave", Count(s => s is "leave" or "leavewithoutpay"));
        Add("Missing punch", Count(s => s == "missingpunch"));
        Add("Off / Holiday", Count(s => s is "weeklyoff" or "holiday" or "weekend" or "offday"));

        var ot = rows.Sum(r => r.OtHours);
        if (ot > 0)
        {
            parts.Add($"OT {ot.ToString("0.##", CultureInfo.InvariantCulture)} h");
        }

        return string.Join("  •  ", parts);
    }

    private static string Normalize(string? status) =>
        (status ?? "").Replace(" ", "", StringComparison.Ordinal).Trim().ToLowerInvariant();

    private static ReportExportSheetDto BuildSheet(
        string sheetName,
        string sheetTitle,
        string headerColor,
        IReadOnlyList<DailyReportRowDto> rows,
        Func<DailyReportRowDto, string> groupKey)
    {
        var groups = rows
            .GroupBy(groupKey)
            .OrderBy(g => g.Key, StringComparer.OrdinalIgnoreCase)
            .Select(g =>
            {
                var groupRows = g.Select((r, i) => ToDetailRow(r, i + 1)).ToList();
                var label = $"{sheetName}: {g.Key}  ({groupRows.Count} {(groupRows.Count == 1 ? "employee" : "employees")})";
                return new ReportExportGroupDto(label, groupRows);
            })
            .ToList();

        return new ReportExportSheetDto(sheetName, sheetTitle, DetailColumns, groups, headerColor);
    }

    private static string GroupByDepartment(DailyReportRowDto r) => OrUnassigned(r.Department);

    private static string GroupBySection(DailyReportRowDto r) => OrUnassigned(r.Section);

    private static string GroupByDesignation(DailyReportRowDto r) => OrUnassigned(r.Designation);

    private static string GroupByLine(DailyReportRowDto r) => OrUnassigned(r.Line);

    private static string OrUnassigned(string? value) => string.IsNullOrWhiteSpace(value) ? "Unassigned" : value.Trim();

    /// <summary>"MissingPunch" → "Missing Punch", "WeeklyOffPresent" → "Weekly Off Present".</summary>
    internal static string StatusLabel(string? status) =>
        string.IsNullOrWhiteSpace(status) ? "" : CamelBoundary().Replace(status.Trim(), " ");

    [GeneratedRegex("(?<=[a-z])(?=[A-Z])")]
    private static partial Regex CamelBoundary();

    internal static IReadOnlyList<string> ToDetailRow(DailyReportRowDto r, int serial) =>
    [
        serial.ToString(CultureInfo.InvariantCulture),
        r.EmployeeId,
        r.EmployeeName,
        r.Designation,
        r.Shift,
        r.InTime ?? "",
        r.OutTime ?? "",
        StatusLabel(r.Status),
        r.OtHours == 0 ? "" : r.OtHours.ToString("0.##", CultureInfo.InvariantCulture),
    ];
}
