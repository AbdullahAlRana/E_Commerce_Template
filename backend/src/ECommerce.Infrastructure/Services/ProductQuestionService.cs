using System.Linq.Expressions;
using System.Text.Encodings.Web;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Questions;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public class ProductQuestionService(AppDbContext db, IEmailSender email, IStoreSettingsService settings, IConfiguration config, INotificationService notifications, ILogger<ProductQuestionService> log) : IProductQuestionService
{
    private const int MaxWaitingPerShopper = 5;

    private static readonly Expression<Func<ProductQuestion, QuestionDto>> Public = q => new QuestionDto { Id = q.Id, UserName = q.UserName, Text = q.Text, Answer = q.Answer, AnsweredAt = q.AnsweredAt, CreatedAt = q.CreatedAt };
    private static readonly Expression<Func<ProductQuestion, StaffQuestionDto>> Staff = q => new StaffQuestionDto
    {
        Id = q.Id, UserName = q.UserName, Text = q.Text, Answer = q.Answer, AnsweredAt = q.AnsweredAt, CreatedAt = q.CreatedAt,
        ProductId = q.ProductId, ProductName = q.Product.Name, ProductSlug = q.Product.Slug
    };
    private IQueryable<ProductQuestion> Live => db.ProductQuestions.AsNoTracking().Where(q => !q.IsDeleted && !q.Product.IsDeleted);

    public async Task<IReadOnlyList<QuestionDto>> GetAnsweredAsync(Guid productId, CancellationToken ct = default)
        => await Live.Where(q => q.ProductId == productId && q.Answer != null && q.Product.IsActive).OrderByDescending(q => q.AnsweredAt).Take(50).Select(Public).ToListAsync(ct);

    public async Task<IReadOnlyList<QuestionDto>> GetMineWaitingAsync(Guid productId, string userId, CancellationToken ct = default)
        => await Live.Where(q => q.ProductId == productId && q.UserId == userId && q.Answer == null).OrderByDescending(q => q.CreatedAt).Select(Public).ToListAsync(ct);

    public async Task<QuestionDto> AskAsync(Guid productId, string userId, string userName, AskQuestionRequest request, CancellationToken ct = default)
    {
        var text = request.Text.Trim();
        if (text.Length < 5) throw new InvalidOperationException("Please write a slightly longer question.");
        if (!await db.Products.AnyAsync(p => p.Id == productId && p.IsActive && !p.IsDeleted, ct)) throw new InvalidOperationException("This product is no longer available.");
        if (await db.ProductQuestions.CountAsync(q => q.UserId == userId && q.Answer == null && !q.IsDeleted, ct) >= MaxWaitingPerShopper)
            throw new InvalidOperationException($"You already have {MaxWaitingPerShopper} questions waiting. We’ll answer those first.");
        var question = new ProductQuestion { ProductId = productId, UserId = userId, UserName = userName, Text = text };
        db.ProductQuestions.Add(question);
        await db.SaveChangesAsync(ct);
        return new QuestionDto { Id = question.Id, UserName = userName, Text = text, CreatedAt = question.CreatedAt };
    }

    public async Task<PagedResult<StaffQuestionDto>> GetAllAsync(int page, int pageSize, bool? answered, CancellationToken ct = default)
    {
        var q = Live;
        if (answered.HasValue) q = q.Where(x => (x.Answer != null) == answered.Value);
        var total = await q.CountAsync(ct);
        // Whoever has waited longest comes first; answered questions show the latest first.
        q = answered == false ? q.OrderBy(x => x.CreatedAt) : q.OrderByDescending(x => x.CreatedAt);
        return new PagedResult<StaffQuestionDto> { Items = await q.Skip((page - 1) * pageSize).Take(pageSize).Select(Staff).ToListAsync(ct), Page = page, PageSize = pageSize, TotalCount = total };
    }

    public Task<int> CountWaitingAsync(CancellationToken ct = default) => Live.CountAsync(q => q.Answer == null, ct);

    public async Task<StaffQuestionDto?> AnswerAsync(Guid id, string staffId, AnswerQuestionRequest request, CancellationToken ct = default)
    {
        var answer = request.Answer.Trim();
        if (answer.Length == 0) throw new InvalidOperationException("Write an answer first.");
        var question = await db.ProductQuestions.FirstOrDefaultAsync(q => q.Id == id && !q.IsDeleted, ct);
        if (question == null) return null;
        var isFirst = question.Answer == null;
        question.Answer = answer;
        question.AnsweredAt ??= DateTime.UtcNow;
        question.AnsweredByUserId = staffId;
        question.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        var dto = await db.ProductQuestions.AsNoTracking().Where(q => q.Id == id).Select(Staff).FirstAsync(ct);
        // Correcting an answer doesn't email the shopper again.
        if (isFirst) await NotifyAsync(question.UserId, dto, ct);
        return dto;
    }

    public async Task<bool> DeleteAsync(Guid id, CancellationToken ct = default)
        => await db.ProductQuestions.Where(q => q.Id == id && !q.IsDeleted).ExecuteUpdateAsync(s => s.SetProperty(q => q.IsDeleted, true).SetProperty(q => q.UpdatedAt, DateTime.UtcNow), ct) > 0;

    /// <summary>Best effort: the answer is saved even when the email can't be sent.</summary>
    private async Task NotifyAsync(string userId, StaffQuestionDto q, CancellationToken ct)
    {
        try
        {
            await notifications.AddAsync(userId, $"question:{q.Id}", "question", "We answered your question", $"About {q.ProductName}.", $"/products/{q.ProductSlug}", ct);
            var to = await db.Users.AsNoTracking().Where(u => u.Id == userId && u.IsActive).Select(u => u.Email).FirstOrDefaultAsync(ct);
            if (string.IsNullOrEmpty(to)) return;
            var enc = HtmlEncoder.Default;
            var origin = (config["Authentication:FrontendOrigin"] ?? config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault() ?? "").TrimEnd('/');
            await email.SendAsync(to, $"Your question about {q.ProductName}",
                $"<p>You asked:</p><blockquote>{enc.Encode(q.Text)}</blockquote><p>Our answer:</p><blockquote>{enc.Encode(q.Answer!)}</blockquote>"
                + $"<p><a href=\"{enc.Encode($"{origin}/products/{Uri.EscapeDataString(q.ProductSlug)}")}\">Back to {enc.Encode(q.ProductName)}</a></p><p>— {enc.Encode((await settings.GetAsync(ct)).StoreName)}</p>", ct);
        }
        catch (Exception e) { log.LogWarning(e, "The shopper could not be emailed about their answered question."); }
    }
}
