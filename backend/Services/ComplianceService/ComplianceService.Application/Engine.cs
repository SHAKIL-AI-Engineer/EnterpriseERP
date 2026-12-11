using System.Globalization;
using System.Text.Json;
using ComplianceService.Domain;
using Erp.BuildingBlocks.SharedKernel;

namespace ComplianceService.Application;

public static class Confidence
{
    /// <summary>Complete data shows the threshold was breached.</summary>
    public const string Confirmed = "Confirmed";
    /// <summary>Possible breach: partial evidence, or depends on records the ERP does not hold.</summary>
    public const string Indicative = "Indicative";
    /// <summary>The rule could not be evaluated for lack of data.</summary>
    public const string InsufficientData = "InsufficientData";
}

public sealed record ComplianceFinding(
    string RuleSetCode,
    string RuleSetName,
    string Category,
    Guid RuleSetVersionId,
    int VersionNo,
    string VersionStatus,
    string RuleCode,
    string RuleName,
    string Severity,
    string Confidence,
    string? Citation,
    string RuleVerification,
    Guid? EmployeeId,
    string? EmployeeCode,
    string? EmployeeName,
    string? WorkLocation,
    DateOnly? From,
    DateOnly? To,
    decimal? Observed,
    decimal? Threshold,
    string? Unit,
    string Message,
    string? Evidence);

/// <summary>How much of the data a rule could actually evaluate. Reported with every result.</summary>
public sealed record RuleCoverage(
    string RuleSetCode,
    string RuleCode,
    string RuleName,
    int Evaluated,
    int Skipped,
    string? SkippedReason);

public sealed record RuleVersionUsed(string RuleSetCode, string RuleSetName, string Category, Guid VersionId, int VersionNo,
    string Status, DateOnly EffectiveFrom, DateOnly? EffectiveTo, string? ContentHash);

public sealed record EvaluationResult(
    IReadOnlyList<ComplianceFinding> Findings,
    IReadOnlyList<RuleCoverage> Coverage,
    IReadOnlyList<RuleVersionUsed> VersionsUsed);

/// <summary>One rule of one version, with its standard, ready to evaluate.</summary>
public sealed record ActiveRule(RuleSet Set, RuleSetVersion Version, RuleDefinition Rule);

/// <summary>Raised when rule parameters are missing or invalid. Thresholds are never defaulted.</summary>
public sealed class RuleConfigurationException(string message)
    : BusinessRuleException("RULE_PARAMETERS_INVALID", message);

/// <summary>Typed, validating view over a rule's ParametersJson.</summary>
public sealed class RuleParameters
{
    private readonly JsonElement _root;
    private readonly string _ruleCode;

    public RuleParameters(string json, string ruleCode)
    {
        _ruleCode = ruleCode;
        try
        {
            using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(json) ? "{}" : json);
            _root = doc.RootElement.Clone();
        }
        catch (JsonException ex)
        {
            throw new RuleConfigurationException($"Rule {ruleCode}: parameters are not valid JSON ({ex.Message}).");
        }
        if (_root.ValueKind != JsonValueKind.Object)
            throw new RuleConfigurationException($"Rule {ruleCode}: parameters must be a JSON object.");
    }

    private bool TryGet(string name, out JsonElement value)
    {
        foreach (var p in _root.EnumerateObject())
            if (string.Equals(p.Name, name, StringComparison.OrdinalIgnoreCase)) { value = p.Value; return value.ValueKind != JsonValueKind.Null; }
        value = default;
        return false;
    }

    public decimal RequiredDecimal(string name, decimal min = decimal.MinValue, decimal max = decimal.MaxValue)
    {
        var v = OptionalDecimal(name) ?? throw new RuleConfigurationException($"Rule {_ruleCode}: parameter '{name}' is required.");
        if (v < min || v > max) throw new RuleConfigurationException($"Rule {_ruleCode}: '{name}' must be between {min} and {max}.");
        return v;
    }

    public decimal? OptionalDecimal(string name)
    {
        if (!TryGet(name, out var e)) return null;
        if (e.ValueKind == JsonValueKind.Number && e.TryGetDecimal(out var d)) return d;
        if (e.ValueKind == JsonValueKind.String && decimal.TryParse(e.GetString(), NumberStyles.Number, CultureInfo.InvariantCulture, out d)) return d;
        throw new RuleConfigurationException($"Rule {_ruleCode}: '{name}' must be a number.");
    }

    public int RequiredInt(string name, int min = int.MinValue, int max = int.MaxValue)
    {
        var d = RequiredDecimal(name, min, max);
        if (d != Math.Floor(d)) throw new RuleConfigurationException($"Rule {_ruleCode}: '{name}' must be a whole number.");
        return (int)d;
    }

    public string? OptionalString(string name) => TryGet(name, out var e) && e.ValueKind == JsonValueKind.String ? e.GetString() : null;

    public DayOfWeek RequiredDayOfWeek(string name)
    {
        var s = OptionalString(name) ?? throw new RuleConfigurationException($"Rule {_ruleCode}: parameter '{name}' is required (e.g. \"Saturday\").");
        return Enum.TryParse<DayOfWeek>(s, true, out var d)
            ? d
            : throw new RuleConfigurationException($"Rule {_ruleCode}: '{name}' must be a day name.");
    }

    public TimeOnly RequiredTime(string name)
    {
        var s = OptionalString(name) ?? throw new RuleConfigurationException($"Rule {_ruleCode}: parameter '{name}' is required (HH:mm).");
        return TimeOnly.TryParseExact(s, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var t)
            ? t
            : throw new RuleConfigurationException($"Rule {_ruleCode}: '{name}' must be HH:mm.");
    }

    public IReadOnlyList<string> RequiredStringList(string name)
    {
        if (!TryGet(name, out var e) || e.ValueKind != JsonValueKind.Array)
            throw new RuleConfigurationException($"Rule {_ruleCode}: parameter '{name}' must be a non-empty array of strings.");
        var list = e.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!.Trim())
            .Where(x => x.Length > 0).ToList();
        if (list.Count == 0) throw new RuleConfigurationException($"Rule {_ruleCode}: '{name}' must not be empty.");
        return list;
    }
}

/// <summary>What an evaluator sees: the rule, its parameters, the facts and the dates the rule applies to.</summary>
public sealed class RuleContext
{
    private readonly List<ComplianceFinding> _findings = [];
    public required ActiveRule Active { get; init; }
    public required RuleParameters Parameters { get; init; }
    public required FactBundle Facts { get; init; }
    /// <summary>Intersection of the evaluation window, the version window and the rule window.</summary>
    public required DateOnly From { get; init; }
    public required DateOnly To { get; init; }
    public int Evaluated { get; set; }
    public int Skipped { get; set; }
    public string? SkippedReason { get; set; }

    public bool Applies(DateOnly day) => day >= From && day <= To;
    public IReadOnlyList<ComplianceFinding> Findings => _findings;

    public void Skip(string reason, int count = 1)
    {
        Skipped += count;
        SkippedReason ??= reason;
    }

    public void Add(string confidence, Guid? employeeId, DateOnly? from, DateOnly? to, decimal? observed, decimal? threshold,
        string? unit, string message, string? evidence = null)
    {
        var e = employeeId is { } id ? Facts.Employee(id) : null;
        var (set, version, rule) = (Active.Set, Active.Version, Active.Rule);
        _findings.Add(new ComplianceFinding(set.Code, set.Name, set.Category, version.Id, version.VersionNo, version.Status,
            rule.Code, rule.Name, rule.Severity, confidence, rule.Citation, rule.VerificationStatus,
            employeeId, e?.EmployeeCode, e?.Name, e?.WorkLocation, from, to,
            observed is null ? null : Math.Round(observed.Value, 2), threshold, unit, message, evidence));
    }
}

public interface IRuleEvaluator
{
    string Kind { get; }
    /// <summary>Plain-language description and the parameters it requires, for the rule editor.</summary>
    string Description { get; }
    IReadOnlyList<string> ParameterNames { get; }
    /// <summary>Throws RuleConfigurationException when parameters are missing or invalid.</summary>
    void Validate(RuleParameters p);
    void Evaluate(RuleContext ctx);
}

public sealed class ComplianceEngine(IEnumerable<IRuleEvaluator> evaluators)
{
    private readonly Dictionary<string, IRuleEvaluator> _byKind =
        evaluators.ToDictionary(e => e.Kind, StringComparer.OrdinalIgnoreCase);

    public static ComplianceEngine CreateDefault() => new(Evaluators.All());

    public IReadOnlyCollection<IRuleEvaluator> Kinds => _byKind.Values;

    public IRuleEvaluator Get(string kind) => _byKind.TryGetValue(kind, out var e)
        ? e
        : throw new RuleConfigurationException($"Unknown rule kind '{kind}'. Known kinds: {string.Join(", ", _byKind.Keys.Order())}.");

    public void Validate(RuleDefinition rule)
    {
        if (!Severity.All.Contains(rule.Severity))
            throw new RuleConfigurationException($"Rule {rule.Code}: severity must be one of {string.Join(", ", Severity.All)}.");
        Get(rule.Kind).Validate(new RuleParameters(rule.ParametersJson, rule.Code));
    }

    public EvaluationResult Evaluate(IEnumerable<ActiveRule> rules, FactBundle facts)
    {
        var findings = new List<ComplianceFinding>();
        var coverage = new List<RuleCoverage>();
        var versions = new Dictionary<Guid, RuleVersionUsed>();
        foreach (var active in rules.Where(r => r.Rule.IsEnabled))
        {
            var (set, version, rule) = (active.Set, active.Version, active.Rule);
            var from = Max(facts.From, version.EffectiveFrom, rule.EffectiveFrom);
            var to = Min(facts.To, version.EffectiveTo, rule.EffectiveTo);
            versions.TryAdd(version.Id, new RuleVersionUsed(set.Code, set.Name, set.Category, version.Id, version.VersionNo,
                version.Status, version.EffectiveFrom, version.EffectiveTo, version.ContentHash));
            if (from > to) continue;

            var evaluator = Get(rule.Kind);
            var parameters = new RuleParameters(rule.ParametersJson, rule.Code);
            evaluator.Validate(parameters);
            var ctx = new RuleContext { Active = active, Parameters = parameters, Facts = facts, From = from, To = to };
            evaluator.Evaluate(ctx);
            findings.AddRange(ctx.Findings);
            coverage.Add(new RuleCoverage(set.Code, rule.Code, rule.Name, ctx.Evaluated, ctx.Skipped, ctx.SkippedReason));
        }
        var ordered = findings
            .OrderBy(f => Severity.Rank(f.Severity))
            .ThenBy(f => f.Confidence == Confidence.Confirmed ? 0 : f.Confidence == Confidence.Indicative ? 1 : 2)
            .ThenBy(f => f.RuleSetCode).ThenBy(f => f.RuleCode).ThenBy(f => f.EmployeeCode).ThenBy(f => f.From)
            .ToList();
        return new EvaluationResult(ordered, coverage, versions.Values.OrderBy(v => v.Category).ThenBy(v => v.RuleSetCode).ToList());
    }

    private static DateOnly Max(DateOnly a, DateOnly b, DateOnly? c)
    {
        var m = a > b ? a : b;
        return c is { } x && x > m ? x : m;
    }

    private static DateOnly Min(DateOnly a, DateOnly? b, DateOnly? c)
    {
        var m = a;
        if (b is { } x && x < m) m = x;
        if (c is { } y && y < m) m = y;
        return m;
    }
}

public static class Weeks
{
    public static DateOnly StartOf(DateOnly day, DayOfWeek weekStartsOn)
    {
        var diff = ((int)day.DayOfWeek - (int)weekStartsOn + 7) % 7;
        return day.AddDays(-diff);
    }
}
