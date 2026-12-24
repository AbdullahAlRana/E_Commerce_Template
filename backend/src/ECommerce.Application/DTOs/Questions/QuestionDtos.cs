using System.ComponentModel.DataAnnotations;

namespace ECommerce.Application.DTOs.Questions;

public class QuestionDto
{
    public Guid Id { get; set; }
    public string UserName { get; set; } = string.Empty;
    public string Text { get; set; } = string.Empty;
    public string? Answer { get; set; }
    public DateTime? AnsweredAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

/// <summary>A question with its product, for the staff list.</summary>
public class StaffQuestionDto : QuestionDto
{
    public Guid ProductId { get; set; }
    public string ProductName { get; set; } = string.Empty;
    public string ProductSlug { get; set; } = string.Empty;
}

public class AskQuestionRequest { [Required, StringLength(600, MinimumLength = 5)] public string Text { get; set; } = string.Empty; }
public class AnswerQuestionRequest { [Required, StringLength(2000, MinimumLength = 1)] public string Answer { get; set; } = string.Empty; }

public class StockAlertRequest { public Guid? VariantId { get; set; } [Required, EmailAddress, MaxLength(256)] public string Email { get; set; } = string.Empty; }

/// <summary>How many shoppers are waiting for a sold-out product.</summary>
public class StockDemandDto
{
    public Guid ProductId { get; set; }
    public string ProductName { get; set; } = string.Empty;
    public string ProductSlug { get; set; } = string.Empty;
    public int StockQuantity { get; set; }
    public int Waiting { get; set; }
    public DateTime LastRequestedAt { get; set; }
}
