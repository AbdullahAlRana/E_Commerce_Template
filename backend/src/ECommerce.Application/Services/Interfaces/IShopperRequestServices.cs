using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Questions;

namespace ECommerce.Application.Services.Interfaces;

public interface IProductQuestionService
{
    /// <summary>Answered questions only.</summary>
    Task<IReadOnlyList<QuestionDto>> GetAnsweredAsync(Guid productId, CancellationToken ct = default);
    /// <summary>This shopper's questions that are still waiting for an answer.</summary>
    Task<IReadOnlyList<QuestionDto>> GetMineWaitingAsync(Guid productId, string userId, CancellationToken ct = default);
    Task<QuestionDto> AskAsync(Guid productId, string userId, string userName, AskQuestionRequest request, CancellationToken ct = default);
    Task<PagedResult<StaffQuestionDto>> GetAllAsync(int page, int pageSize, bool? answered, CancellationToken ct = default);
    Task<int> CountWaitingAsync(CancellationToken ct = default);
    Task<StaffQuestionDto?> AnswerAsync(Guid id, string staffId, AnswerQuestionRequest request, CancellationToken ct = default);
    Task<bool> DeleteAsync(Guid id, CancellationToken ct = default);
}

public interface IStockAlertService
{
    Task SubscribeAsync(Guid productId, Guid? variantId, string email, string? userId, CancellationToken ct = default);
    Task<IReadOnlyList<StockDemandDto>> GetDemandAsync(CancellationToken ct = default);
    /// <summary>Emails everyone waiting for a product that is back in stock. Returns how many emails were sent.</summary>
    Task<int> SendDueAsync(CancellationToken ct = default);
}
