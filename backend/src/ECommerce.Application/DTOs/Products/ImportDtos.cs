namespace ECommerce.Application.DTOs.Products;

/// <param name="Applied">False for a check, which changes nothing.</param>
public sealed record ImportResultDto(bool Applied, int Created, int Updated, int Unchanged, IReadOnlyList<ImportProblemDto> Problems, IReadOnlyList<string> NewCategories, IReadOnlyList<string> NewBrands);
public sealed record ImportProblemDto(int Line, string? Sku, string Message);
