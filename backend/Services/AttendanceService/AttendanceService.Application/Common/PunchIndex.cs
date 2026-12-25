using AttendanceService.Application.Common.Interfaces;

namespace AttendanceService.Application.Common;

/// <summary>
/// Punches grouped by punch number (hash lookup) and sorted by time, so one employee's shift window is found by
/// binary search: O(log n) per employee and day instead of scanning every punch.
/// </summary>
public sealed class PunchIndex
{
    private static readonly PunchRecordRow[] None = [];
    private readonly Dictionary<int, PunchRecordRow[]> byNumber;

    public PunchIndex(IEnumerable<PunchRecordRow> punches) =>
        byNumber = punches
            .Where(p => p.PunchNumber > 0)
            .GroupBy(p => p.PunchNumber)
            .ToDictionary(g => g.Key, g => g.OrderBy(p => p.PunchTime).ToArray());

    /// <summary>The punches with <paramref name="from"/> &lt;= time &lt;= <paramref name="to"/>, in time order.</summary>
    public ReadOnlySpan<PunchRecordRow> Between(int punchNumber, DateTime from, DateTime to)
    {
        var rows = byNumber.GetValueOrDefault(punchNumber, None);
        var first = CountBefore(rows, from, orEqual: false);
        var end = CountBefore(rows, to, orEqual: true);
        return end > first ? rows.AsSpan(first, end - first) : [];
    }

    /// <summary>How many sorted rows are before <paramref name="time"/> (or at it, with <paramref name="orEqual"/>).</summary>
    private static int CountBefore(PunchRecordRow[] rows, DateTime time, bool orEqual)
    {
        int low = 0, high = rows.Length;
        while (low < high)
        {
            var mid = (low + high) >>> 1;
            if (rows[mid].PunchTime < time || (orEqual && rows[mid].PunchTime == time))
                low = mid + 1;
            else
                high = mid;
        }

        return low;
    }
}
