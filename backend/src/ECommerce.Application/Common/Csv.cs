using System.Globalization;
using System.Text;

namespace ECommerce.Application.Common;

/// <summary>Builds CSV files that open correctly in Excel and Google Sheets.</summary>
public static class Csv
{
    public static byte[] Write(IEnumerable<string> headers, IEnumerable<object?[]> rows)
    {
        var text = new StringBuilder();
        text.AppendJoin(',', headers.Select(h => Cell(h))).Append("\r\n");
        foreach (var row in rows) text.AppendJoin(',', row.Select(Cell)).Append("\r\n");
        // The byte order mark tells Excel the file is UTF-8.
        return [.. Encoding.UTF8.GetPreamble(), .. Encoding.UTF8.GetBytes(text.ToString())];
    }

    private static string Cell(object? value)
    {
        if (value is null) return "";
        if (value is DateTime date) return date.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);
        if (value is bool yes) return yes ? "Yes" : "No";
        if (value is not string s) return Convert.ToString(value, CultureInfo.InvariantCulture) ?? "";
        // Text typed by shoppers must never run as a spreadsheet formula.
        if (s.Length > 0 && "=+-@\t\r".Contains(s[0])) s = "'" + s;
        return s.AsSpan().IndexOfAny(",\"\r\n") >= 0 ? $"\"{s.Replace("\"", "\"\"")}\"" : s;
    }
}
