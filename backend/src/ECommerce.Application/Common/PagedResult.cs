namespace ECommerce.Application.Common;

public class PagedResult<T>
{
    public IReadOnlyList<T> Items { get; set; } = Array.Empty<T>();
    public int Page { get; set; }
    public int PageSize { get; set; }
    public int TotalCount { get; set; }
    /// <summary>Product search: what the results are for, when nothing matched the words that were typed.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public string? ShownFor { get; set; }
    public int TotalPages => (int)Math.Ceiling(TotalCount / (double)PageSize);
}