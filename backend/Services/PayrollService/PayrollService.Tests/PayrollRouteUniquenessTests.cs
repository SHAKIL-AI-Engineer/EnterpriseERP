using System.Reflection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using PayrollService.Api.Controllers;
using Xunit;

namespace PayrollService.Tests;

public class PayrollRouteUniquenessTests
{
    /// <summary>Two actions on the same verb + path make ASP.NET throw AmbiguousMatchException (HTTP 500) on every call.</summary>
    [Fact]
    public void No_two_payroll_actions_share_a_verb_and_path()
    {
        var routes = typeof(PayrollController).Assembly.GetTypes()
            .Where(t => typeof(ControllerBase).IsAssignableFrom(t) && !t.IsAbstract)
            .SelectMany(controller =>
            {
                var prefix = controller.GetCustomAttribute<RouteAttribute>()?.Template ?? "";
                var name = controller.Name.Replace("Controller", "");
                return controller.GetMethods(BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly)
                    .SelectMany(action => action.GetCustomAttributes<HttpMethodAttribute>().SelectMany(http =>
                        http.HttpMethods.Select(verb => (
                            Key: $"{verb} {Normalize(Combine(prefix, http.Template).Replace("[controller]", name))}",
                            Action: $"{controller.Name}.{action.Name}"))));
            })
            .ToList();

        var duplicates = routes.GroupBy(r => r.Key)
            .Where(g => g.Count() > 1)
            .Select(g => $"{g.Key}: {string.Join(", ", g.Select(x => x.Action))}")
            .ToList();

        Assert.True(duplicates.Count == 0, "Ambiguous routes:\n" + string.Join("\n", duplicates));
    }

    private static string Combine(string prefix, string? template) =>
        template is null ? prefix : template.StartsWith('/') || template.StartsWith("api/", StringComparison.OrdinalIgnoreCase) ? template : $"{prefix}/{template}";

    // Route parameters with different names still collide: {id} and {employeeId:guid} match the same URLs.
    private static string Normalize(string path) =>
        System.Text.RegularExpressions.Regex.Replace(path.Trim('/').ToLowerInvariant(), @"\{[^}]+\}", "{}");
}
