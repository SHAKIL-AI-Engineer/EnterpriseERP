using System.Net;
using System.Text;
using System.Text.Json;
using PayrollService.Infrastructure.ExternalServices;
using Xunit;

namespace PayrollService.Tests;

public class EmployeeServiceClientPagingTests
{
    private static readonly Guid Company = Guid.NewGuid();

    /// <summary>Fake HR list endpoint: caps pages at 100 rows like PagedRequest does.</summary>
    private sealed class FakeHr(int total, bool nestedItems) : HttpMessageHandler
    {
        public List<string> Requests { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add(request.RequestUri!.PathAndQuery);
            var query = System.Web.HttpUtility.ParseQueryString(request.RequestUri.Query);
            var page = int.Parse(query["page"]!);
            var size = Math.Min(100, int.Parse(query["pageSize"]!));
            var rows = Enumerable.Range((page - 1) * size, Math.Max(0, Math.Min(size, total - (page - 1) * size)))
                .Select(i => new
                {
                    id = new Guid(i + 1, 0, 0, new byte[8]),
                    companyId = Company,
                    employeeID = $"E{i:0000}",
                    fullName = $"Employee {i}",
                    status = query["status"],
                    // HR serialises DateTime, not DateOnly — this used to fail the whole page.
                    joinDate = "2026-11-01T00:00:00",
                })
                .ToList();
            var totalPages = (int)Math.Ceiling(total / (double)size);
            object body = nestedItems
                ? new { success = true, data = new { items = rows } }
                : new { success = true, data = rows, pagination = new { page, pageSize = size, totalCount = total, totalPages } };
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json"),
            });
        }
    }

    private static (EmployeeServiceClient Client, FakeHr Hr) Create(int total, bool nestedItems = false)
    {
        var hr = new FakeHr(total, nestedItems);
        return (new EmployeeServiceClient(new HttpClient(hr) { BaseAddress = new Uri("http://hr.local") }), hr);
    }

    [Fact]
    public async Task Maps_names_and_datetime_join_dates_from_hr()
    {
        var (client, _) = Create(total: 3);

        var employees = await client.GetActiveEmployeesAsync(Company);

        Assert.Equal(3, employees.Count);
        var first = employees.Single(e => e.EmployeeCode == "E0000");
        Assert.Equal("Employee 0", first.EmployeeName);
        Assert.Equal(new DateOnly(2026, 11, 1), first.JoinDate);
    }

    [Fact]
    public async Task Reads_every_page_not_only_the_first_100()
    {
        var (client, hr) = Create(total: 250);

        var employees = await client.GetActiveEmployeesAsync(Company);

        Assert.Equal(250, employees.Count);
        Assert.Equal(250, employees.Select(e => e.EmployeeId).Distinct().Count());
        Assert.Equal(3, hr.Requests.Count);
        Assert.All(hr.Requests, r => Assert.Contains("pageSize=100", r));
    }

    [Fact]
    public async Task Accepts_the_older_nested_items_shape()
    {
        var (client, _) = Create(total: 40, nestedItems: true);

        var employees = await client.GetActiveEmployeesAsync(Company);

        Assert.Equal(40, employees.Count);
    }

    [Fact]
    public async Task Resigned_list_is_paged_too()
    {
        var (client, hr) = Create(total: 120);

        var employees = await client.GetResignedEmployeesAsync(Company, 2026, 10);

        Assert.Equal(120, employees.Count);
        Assert.All(hr.Requests, r => Assert.Contains("status=Resigned", r));
    }
}
