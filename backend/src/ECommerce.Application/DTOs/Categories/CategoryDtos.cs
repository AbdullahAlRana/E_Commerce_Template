namespace ECommerce.Application.DTOs.Categories;

public static class CategoryRules
{
    /// <summary>Top level is depth 1, so a five-level tree is Home › 1 › 2 › 3 › 4 › 5.</summary>
    public const int MaxDepth = 5;
}

public class CategoryCrumb
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
}

public class CategoryDto
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string? ImageUrl { get; set; }
    public Guid? ParentCategoryId { get; set; }
    public string? ParentCategoryName { get; set; }
    public bool IsActive { get; set; }
    /// <summary>Products directly in this category.</summary>
    public int ProductCount { get; set; }
    /// <summary>Products in this category and every subcategory below it.</summary>
    public int TotalProductCount { get; set; }
    public int Depth { get; set; }
    public int ChildCount { get; set; }
    /// <summary>Ancestors from the top level down to (and including) this category, for breadcrumbs.</summary>
    public List<CategoryCrumb> Path { get; set; } = new();
}

public class CategoryTreeNode
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string? ImageUrl { get; set; }
    public Guid? ParentCategoryId { get; set; }
    public bool IsActive { get; set; }
    public int ProductCount { get; set; }
    public int TotalProductCount { get; set; }
    public int Depth { get; set; }
    public List<CategoryTreeNode> Children { get; set; } = new();
}

public class CreateCategoryRequest
{
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string? ImageUrl { get; set; }
    public Guid? ParentCategoryId { get; set; }
    public bool IsActive { get; set; } = true;
}

public class UpdateCategoryRequest : CreateCategoryRequest { }

public class MoveCategoryRequest
{
    /// <summary>New parent, or null to make it a top-level category.</summary>
    public Guid? ParentCategoryId { get; set; }
}
