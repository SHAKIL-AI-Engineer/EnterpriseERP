using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using PayrollService.Application;
using PayrollService.Domain.Entities;

using Erp.BuildingBlocks.SharedKernel;

namespace PayrollService.Infrastructure.ExternalServices;

public sealed class EmployeeServiceClient(HttpClient httpClient) : IEmployeeServiceClient
{
    /// <summary>
    /// HR sends dates as <c>2026-11-01T00:00:00</c>; the default DateOnly reader rejects that, which failed the whole
    /// employee page and left payroll with no names. <see cref="LenientDateOnlyConverter"/> accepts both forms.
    /// </summary>
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Converters = { new LenientDateOnlyConverter() },
    };

    private sealed class LenientDateOnlyConverter : System.Text.Json.Serialization.JsonConverter<DateOnly>
    {
        public override DateOnly Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            var text = reader.GetString();
            if (string.IsNullOrWhiteSpace(text)) return default;
            if (DateOnly.TryParse(text, System.Globalization.CultureInfo.InvariantCulture, out var d)) return d;
            if (DateTime.TryParse(text, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.RoundtripKind, out var dt)) return DateOnly.FromDateTime(dt);
            throw new JsonException($"Unrecognised date: {text}");
        }

        public override void Write(Utf8JsonWriter writer, DateOnly value, JsonSerializerOptions options) =>
            writer.WriteStringValue(value.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture));
    }

    public async Task<IReadOnlyList<EmployeeSnapshot>> GetActiveEmployeesAsync(Guid companyId, CancellationToken cancellationToken = default)
    {
        var items = await ListEmployeesAsync(companyId, "status=Active", cancellationToken);
        return items
            .Where(x => string.Equals(x.Status, "Active", StringComparison.OrdinalIgnoreCase))
            .Select(MapEmployee)
            .ToList();
    }

    public async Task<IReadOnlyList<EmployeeSnapshot>> GetEmployeesEmployedBetweenAsync(
        Guid companyId, DateOnly periodStart, DateOnly periodEnd, CancellationToken cancellationToken = default)
    {
        // HR filters by employment period; the same rule is re-applied here so payroll never depends on it alone.
        var items = await ListEmployeesAsync(
            companyId,
            $"status=all&employedFrom={periodStart:yyyy-MM-dd}&employedTo={periodEnd:yyyy-MM-dd}",
            cancellationToken);
        return items
            .Select(MapEmployee)
            .Where(e => EmploymentPeriod.IsEligible(e, periodStart, periodEnd))
            .ToList();
    }

    public async Task<EmployeeSnapshot?> GetEmployeeByIdAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default)
    {
        try
        {
            var response = await httpClient.GetAsync($"/api/v1/hr/Employees/{employeeId}", cancellationToken);
            if (response.StatusCode == System.Net.HttpStatusCode.NotFound)
            {
                return null;
            }

            response.EnsureSuccessStatusCode();
            var payload = await response.Content.ReadFromJsonAsync<HrApiResponse<HrEmployeeDetails>>(JsonOptions, cancellationToken);
            return payload?.Data is null ? null : MapEmployee(payload.Data, companyId);
        }
        catch (Exception)
        {
            return null;
        }
    }

    public async Task<DateOnly?> GetEmployeeJoinDateAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default)
    {
        var employee = await GetEmployeeByIdAsync(companyId, employeeId, cancellationToken);
        return employee?.JoinDate;
    }

    public async Task<IReadOnlyList<EmployeeSnapshot>> GetResignedEmployeesAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default)
    {
        var items = await ListEmployeesAsync(companyId, "status=Resigned", cancellationToken);
        return items.Select(MapEmployee).ToList();
    }

    public async Task<EmployeeSalary?> TryResolveHrSalaryAsync(
        Guid companyId,
        Guid employeeId,
        DateOnly periodStart,
        DateOnly periodEnd,
        CancellationToken cancellationToken = default)
    {
        try
        {
            var response = await httpClient.GetAsync($"/api/v1/hr/Employees/{employeeId}", cancellationToken);
            if (response.StatusCode == System.Net.HttpStatusCode.NotFound)
            {
                return null;
            }

            response.EnsureSuccessStatusCode();
            var payload = await response.Content.ReadFromJsonAsync<HrApiResponse<HrEmployeeDetails>>(JsonOptions, cancellationToken);
            var details = payload?.Data;
            if (details is null || details.CompanyId != companyId || details.CurrentSalaryInfo is null)
            {
                return null;
            }

            var hrSalary = details.CurrentSalaryInfo;
            if (hrSalary.GrossSalary <= 0)
            {
                return null;
            }

            var effectiveFrom = DateOnly.FromDateTime(hrSalary.EffectiveFrom);
            if (effectiveFrom > periodEnd)
            {
                return null;
            }

            return new EmployeeSalary
            {
                CompanyId = companyId,
                EmployeeId = employeeId,
                SalaryCalculationType = "Monthly",
                GrossSalary = hrSalary.GrossSalary,
                BasicSalary = hrSalary.BasicSalary,
                HouseRent = hrSalary.HouseRent,
                MedicalAllowance = hrSalary.MedicalAllowance,
                ConveyanceAllowance = hrSalary.ConveyanceAllowance,
                FoodAllowance = hrSalary.FoodAllowance,
                EffectiveFrom = effectiveFrom,
                IsCurrent = true,
            };
        }
        catch (Exception)
        {
            return null;
        }
    }

    private static EmployeeSnapshot MapEmployee(HrEmployeeListItem item) => new(
        item.Id,
        item.CompanyId,
        item.JoinDate ?? DateOnly.FromDateTime(BusinessTime.Now),
        string.Equals(item.Status, "Active", StringComparison.OrdinalIgnoreCase),
        item.BankAccountNo,
        item.BankName,
        item.EmployeeID,
        item.FullName,
        item.DepartmentId,
        item.DepartmentName,
        item.SectionId,
        item.SectionName,
        item.DesignationId,
        item.DesignationName,
        item.LineId,
        item.LineName,
        item.IsOtEnabled,
        SeparationDate: item.SeparationDate,
        Status: item.Status);

    private static EmployeeSnapshot MapEmployee(HrEmployeeDetails item, Guid companyId) => new(
        item.Id,
        companyId,
        item.JoinDate ?? DateOnly.FromDateTime(BusinessTime.Now),
        string.Equals(item.Status, "Active", StringComparison.OrdinalIgnoreCase),
        item.BankAccountNo,
        item.BankName,
        item.EmployeeID,
        item.FullName,
        item.DepartmentId,
        item.DepartmentName,
        item.SectionId,
        item.SectionName,
        item.DesignationId,
        item.DesignationName,
        item.LineId,
        item.LineName,
        item.IsOtEnabled);

    /// <summary>HR allows at most 100 rows per page, so read every page.</summary>
    private const int HrPageSize = 100;

    /// <summary>Safety stop: 1,000 pages of 100 is far above any company's headcount.</summary>
    private const int MaxPages = 1000;

    /// <summary>
    /// Every employee of the company with the given status. HR caps a page at 100 rows, so a single request
    /// silently dropped everyone after the first page. An HR failure returns what was read so far (as before).
    /// </summary>
    private async Task<List<HrEmployeeListItem>> ListEmployeesAsync(Guid companyId, string filter, CancellationToken cancellationToken)
    {
        var all = new List<HrEmployeeListItem>();
        try
        {
            for (var page = 1; page <= MaxPages; page++)
            {
                var response = await httpClient.GetAsync(
                    $"/api/v1/hr/Employees?companyId={companyId}&{filter}&page={page}&pageSize={HrPageSize}",
                    cancellationToken);
                response.EnsureSuccessStatusCode();
                var json = await response.Content.ReadAsStringAsync(cancellationToken);
                var (items, totalPages) = ParseEmployeePage(json);
                all.AddRange(items);
                if (items.Count == 0 || page >= (totalPages ?? int.MaxValue) || (totalPages is null && items.Count < HrPageSize))
                {
                    break;
                }
            }
        }
        catch (Exception) when (!cancellationToken.IsCancellationRequested)
        {
            // Keep the existing contract: callers treat HR being unavailable as "no employees".
        }

        return all.GroupBy(x => x.Id).Select(g => g.First()).ToList();
    }

    /// <summary>Reads one HR list page; accepts <c>data: [...]</c> (paginated response) and <c>data: { items: [...] }</c>.</summary>
    private static (List<HrEmployeeListItem> Items, int? TotalPages) ParseEmployeePage(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        int? totalPages = root.TryGetProperty("pagination", out var pagination)
            && pagination.TryGetProperty("totalPages", out var tp) && tp.TryGetInt32(out var n) ? n : null;

        if (!root.TryGetProperty("data", out var data))
        {
            return ([], totalPages);
        }

        var array = data.ValueKind == JsonValueKind.Array ? data
            : data.ValueKind == JsonValueKind.Object && data.TryGetProperty("items", out var nested) ? nested
            : default;
        if (array.ValueKind != JsonValueKind.Array)
        {
            return ([], totalPages);
        }

        if (totalPages is null && data.ValueKind == JsonValueKind.Object && data.TryGetProperty("totalPages", out var innerPages) && innerPages.TryGetInt32(out var m))
        {
            totalPages = m;
        }

        return (array.Deserialize<List<HrEmployeeListItem>>(JsonOptions) ?? [], totalPages);
    }

    private sealed class HrApiResponse<T>
    {
        [JsonPropertyName("data")]
        public T? Data { get; init; }
    }

    private sealed class HrEmployeeListItem
    {
        [JsonPropertyName("id")]
        public Guid Id { get; init; }

        [JsonPropertyName("companyId")]
        public Guid CompanyId { get; init; }

        [JsonPropertyName("employeeID")]
        public string EmployeeID { get; init; } = string.Empty;

        [JsonPropertyName("fullName")]
        public string FullName { get; init; } = string.Empty;

        [JsonPropertyName("status")]
        public string Status { get; init; } = string.Empty;

        [JsonPropertyName("designationName")]
        public string? DesignationName { get; init; }

        [JsonPropertyName("departmentName")]
        public string? DepartmentName { get; init; }

        [JsonPropertyName("joinDate")]
        public DateOnly? JoinDate { get; init; }

        public DateOnly? SeparationDate { get; init; }

        [JsonPropertyName("departmentId")]
        public int? DepartmentId { get; init; }

        [JsonPropertyName("sectionId")]
        public int? SectionId { get; init; }

        [JsonPropertyName("sectionName")]
        public string? SectionName { get; init; }

        [JsonPropertyName("designationId")]
        public int? DesignationId { get; init; }

        [JsonPropertyName("lineId")]
        public int? LineId { get; init; }

        [JsonPropertyName("lineName")]
        public string? LineName { get; init; }

        [JsonPropertyName("bankAccountNo")]
        public string? BankAccountNo { get; init; }

        [JsonPropertyName("bankName")]
        public string? BankName { get; init; }

        [JsonPropertyName("isOtEnabled")]
        public bool IsOtEnabled { get; init; } = true;
    }

    private sealed class HrEmployeeDetails
    {
        [JsonPropertyName("id")]
        public Guid Id { get; init; }

        [JsonPropertyName("companyId")]
        public Guid CompanyId { get; init; }

        [JsonPropertyName("employeeID")]
        public string EmployeeID { get; init; } = string.Empty;

        [JsonPropertyName("fullName")]
        public string FullName { get; init; } = string.Empty;

        [JsonPropertyName("status")]
        public string Status { get; init; } = string.Empty;

        [JsonPropertyName("joinDate")]
        public DateOnly? JoinDate { get; init; }

        [JsonPropertyName("departmentId")]
        public int? DepartmentId { get; init; }

        [JsonPropertyName("departmentName")]
        public string? DepartmentName { get; init; }

        [JsonPropertyName("sectionId")]
        public int? SectionId { get; init; }

        [JsonPropertyName("sectionName")]
        public string? SectionName { get; init; }

        [JsonPropertyName("designationId")]
        public int? DesignationId { get; init; }

        [JsonPropertyName("designationName")]
        public string? DesignationName { get; init; }

        [JsonPropertyName("lineId")]
        public int? LineId { get; init; }

        [JsonPropertyName("lineName")]
        public string? LineName { get; init; }

        [JsonPropertyName("bankAccountNo")]
        public string? BankAccountNo { get; init; }

        [JsonPropertyName("bankName")]
        public string? BankName { get; init; }

        [JsonPropertyName("isOtEnabled")]
        public bool IsOtEnabled { get; init; } = true;

        [JsonPropertyName("currentSalaryInfo")]
        public HrEmployeeSalaryInfo? CurrentSalaryInfo { get; init; }
    }

    private sealed class HrEmployeeSalaryInfo
    {
        [JsonPropertyName("basicSalary")]
        public decimal BasicSalary { get; init; }

        [JsonPropertyName("houseRent")]
        public decimal HouseRent { get; init; }

        [JsonPropertyName("medicalAllowance")]
        public decimal MedicalAllowance { get; init; }

        [JsonPropertyName("conveyanceAllowance")]
        public decimal ConveyanceAllowance { get; init; }

        [JsonPropertyName("foodAllowance")]
        public decimal FoodAllowance { get; init; }

        [JsonPropertyName("grossSalary")]
        public decimal GrossSalary { get; init; }

        [JsonPropertyName("effectiveFrom")]
        public DateTime EffectiveFrom { get; init; }
    }
}

public sealed class AttendanceServiceClient(HttpClient httpClient) : IAttendanceServiceClient
{
    public async Task<AttendanceSummary?> GetApprovedMonthlySummaryAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default, DateOnly? from = null, DateOnly? to = null)
    {
        try
        {
            using var response = await httpClient.GetAsync(
                $"/api/v1/attendance/monthly-summary/approved?companyId={companyId}&employeeId={employeeId}&year={year}&month={month}"
                + (from is { } f ? $"&from={f:yyyy-MM-dd}" : string.Empty)
                + (to is { } t ? $"&to={t:yyyy-MM-dd}" : string.Empty),
                cancellationToken);
            if (response.StatusCode == System.Net.HttpStatusCode.NotFound)
            {
                return null;
            }

            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<AttendanceSummary>(cancellationToken: cancellationToken);
        }
        catch (Exception)
        {
            return null;
        }
    }

    private const int BulkChunkSize = 5000;

    /// <summary>One POST per 5,000 employees instead of one GET per employee.</summary>
    public async Task<IReadOnlyDictionary<Guid, AttendanceSummary>> GetApprovedMonthlySummariesAsync(
        Guid companyId, int year, int month, IReadOnlyList<AttendanceWindowRequest> employees, CancellationToken cancellationToken = default)
    {
        var result = new Dictionary<Guid, AttendanceSummary>(employees.Count);
        foreach (var chunk in employees.Chunk(BulkChunkSize))
        {
            try
            {
                using var response = await httpClient.PostAsJsonAsync(
                    "/api/v1/attendance/monthly-summary/approved/bulk",
                    new { companyId, year, month, employees = chunk.Select(e => new { e.EmployeeId, e.From, e.To }) },
                    cancellationToken);
                response.EnsureSuccessStatusCode();
                var rows = await response.Content.ReadFromJsonAsync<List<AttendanceSummary>>(cancellationToken: cancellationToken) ?? [];
                foreach (var row in rows)
                {
                    result[row.EmployeeId] = row;
                }
            }
            catch (Exception) when (!cancellationToken.IsCancellationRequested)
            {
                // Bulk endpoint unavailable (e.g. an older Attendance service): fall back to one request each.
                foreach (var e in chunk)
                {
                    if (await GetApprovedMonthlySummaryAsync(companyId, e.EmployeeId, year, month, cancellationToken, e.From, e.To) is { } summary)
                    {
                        result[e.EmployeeId] = summary;
                    }
                }
            }
        }

        return result;
    }

    public async Task<AttendanceBillTotals> GetMonthlyBillTotalsAsync(
        Guid companyId, int year, int month, IReadOnlyList<string> billTypes, CancellationToken cancellationToken = default)
    {
        if (billTypes.Count == 0)
        {
            return new AttendanceBillTotals([], []);
        }

        // No silent fallback: paying bills in salary from a failed read would underpay everyone.
        using var response = await httpClient.PostAsJsonAsync(
            "/api/v1/attendance/monthly-summary/bill-totals",
            new { companyId, year, month, billTypes },
            cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"Could not read the month's {string.Join("/", billTypes)} bills from Attendance (HTTP {(int)response.StatusCode}).");
        }

        return await response.Content.ReadFromJsonAsync<AttendanceBillTotals>(cancellationToken: cancellationToken)
               ?? new AttendanceBillTotals([], []);
    }

    public async Task<bool> IsMonthlyAttendanceApprovedAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default)
    {
        try
        {
            using var response = await httpClient.GetAsync(
                $"/api/v1/attendance/monthly-summary/is-approved?companyId={companyId}&year={year}&month={month}",
                cancellationToken);
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<bool>(cancellationToken: cancellationToken);
        }
        catch (Exception)
        {
            return false;
        }
    }
}

public sealed class LeaveServiceClient(HttpClient httpClient) : ILeaveServiceClient
{
    public async Task<decimal> GetApprovedLeaveEncashmentAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default)
    {
        try
        {
            return await httpClient.GetFromJsonAsync<decimal>($"/api/v1/leaves/encashment/approved?companyId={companyId}&employeeId={employeeId}&year={year}&month={month}", cancellationToken);
        }
        catch (HttpRequestException)
        {
            return 0;
        }
    }

    /// <summary>
    /// One bulk request. If the Leave service has no bulk endpoint, one probe decides: when the single-employee
    /// endpoint answers, ask per employee; when it does not exist either, every amount is 0 (as before), without
    /// sending one failing request per employee.
    /// </summary>
    public async Task<IReadOnlyDictionary<Guid, decimal>> GetApprovedLeaveEncashmentsAsync(
        Guid companyId, int year, int month, IReadOnlyList<Guid> employeeIds, CancellationToken cancellationToken = default)
    {
        var result = employeeIds.Distinct().ToDictionary(id => id, _ => 0m);
        if (result.Count == 0)
        {
            return result;
        }

        try
        {
            using var bulk = await httpClient.PostAsJsonAsync(
                $"/api/v1/leaves/encashment/approved/bulk?companyId={companyId}&year={year}&month={month}", result.Keys, cancellationToken);
            if (bulk.IsSuccessStatusCode)
            {
                var amounts = await bulk.Content.ReadFromJsonAsync<Dictionary<Guid, decimal>>(cancellationToken: cancellationToken) ?? [];
                foreach (var (id, amount) in amounts.Where(a => result.ContainsKey(a.Key)))
                {
                    result[id] = amount;
                }

                return result;
            }

            var first = result.Keys.First();
            using var probe = await httpClient.GetAsync(
                $"/api/v1/leaves/encashment/approved?companyId={companyId}&employeeId={first}&year={year}&month={month}", cancellationToken);
            if (!probe.IsSuccessStatusCode)
            {
                return result;
            }

            result[first] = await probe.Content.ReadFromJsonAsync<decimal>(cancellationToken: cancellationToken);
            foreach (var id in result.Keys.Skip(1).ToList())
            {
                result[id] = await GetApprovedLeaveEncashmentAsync(companyId, id, year, month, cancellationToken);
            }
        }
        catch (HttpRequestException)
        {
        }

        return result;
    }
}

public sealed class CompanyServiceClient(HttpClient httpClient) : ICompanyServiceClient
{
    public async Task<CompanySnapshot?> GetCompanyAsync(Guid companyId, CancellationToken cancellationToken = default)
    {
        return await httpClient.GetFromJsonAsync<CompanySnapshot?>($"/api/v1/companies/{companyId}", cancellationToken);
    }
}

public sealed class NotificationServiceClient(HttpClient httpClient) : INotificationServiceClient
{
    private readonly HttpClient _httpClient = httpClient;

    public async Task SendPayrollApprovalNotificationAsync(Guid companyId, Guid payrollPeriodId, CancellationToken cancellationToken = default)
    {
        try
        {
            await _httpClient.PostAsJsonAsync("/api/v1/notification/send", new
            {
                recipientId = companyId,
                type = "InApp",
                subject = "Payroll Approved",
                body = $"Payroll for period {payrollPeriodId} has been approved and is ready for disbursement."
            }, cancellationToken);
        }
        catch { /* notification failure must not block payroll processing */ }
    }

    public async Task SendPayslipNotificationAsync(Guid companyId, Guid employeeId, Guid payrollPeriodId, CancellationToken cancellationToken = default)
    {
        try
        {
            await _httpClient.PostAsJsonAsync("/api/v1/notification/send", new
            {
                recipientId = employeeId,
                type = "InApp",
                subject = "Your Payslip is Ready",
                body = $"Your payslip for payroll period {payrollPeriodId} is now available."
            }, cancellationToken);
        }
        catch { /* notification failure must not block payslip generation */ }
    }
}

/// <summary>HTTP client for AttendanceService early minutes (used when Payroll runs on its own).</summary>
public sealed class AttendanceEarlyMinutesHttpClient(HttpClient httpClient) : PayrollService.Application.HrOps.IAttendanceEarlyMinutesClient
{
    public async Task<IReadOnlyList<PayrollService.Application.HrOps.EarlyMinutesSnapshot>> GetEarlyMinutesAsync(
        Guid companyId, int year, int month, CancellationToken cancellationToken = default)
    {
        using var response = await httpClient.GetAsync(
            $"/api/v1/attendance/early-minutes?companyId={companyId}&year={year}&month={month}", cancellationToken);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<EarlyMinutesEnvelope>(cancellationToken: cancellationToken);
        return body?.Data ?? [];
    }

    private sealed class EarlyMinutesEnvelope
    {
        public List<PayrollService.Application.HrOps.EarlyMinutesSnapshot>? Data { get; set; }
    }
}
