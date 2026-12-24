using System.Text;

namespace ECommerce.Application.Common;

/// <summary>Reads CSV files from Excel, Google Sheets and our own exports: quotes, line breaks in cells, and commas, semicolons or tabs between cells.</summary>
public static class CsvReader
{
    public static List<string[]> Read(string text, int maxRows)
    {
        text = text.TrimStart('\uFEFF');
        var firstLine = text.AsSpan(0, text.IndexOf('\n') is var n and >= 0 ? n : text.Length);
        var separator = new[] { ',', ';', '\t' }.Zip([firstLine.Count(','), firstLine.Count(';'), firstLine.Count('\t')]).MaxBy(x => x.Second).First;
        var rows = new List<string[]>(); var row = new List<string>(); var cell = new StringBuilder(); var quoted = false;
        void EndCell()
        {
            var v = cell.ToString(); cell.Clear();
            // Undoes the mark our export puts in front of text that a spreadsheet would run as a formula.
            row.Add(v.Length > 1 && v[0] == '\'' && "=+-@".Contains(v[1]) ? v[1..] : v);
        }
        void EndRow()
        {
            EndCell();
            if (row.Any(c => !string.IsNullOrWhiteSpace(c))) { if (rows.Count >= maxRows) throw new InvalidOperationException($"The file has more than {maxRows - 1:N0} lines. Split it into smaller files."); rows.Add([.. row]); }
            row.Clear();
        }
        for (var i = 0; i < text.Length; i++)
        {
            var c = text[i];
            if (quoted) { if (c != '"') cell.Append(c); else if (i + 1 < text.Length && text[i + 1] == '"') { cell.Append('"'); i++; } else quoted = false; }
            else if (c == '"' && cell.Length == 0) quoted = true;
            else if (c == separator) EndCell();
            else if (c == '\n') EndRow();
            else if (c != '\r') cell.Append(c);
        }
        if (quoted) throw new InvalidOperationException("The file isn’t a valid CSV: a quotation mark is never closed.");
        if (cell.Length > 0 || row.Count > 0) EndRow();
        return rows;
    }
}
