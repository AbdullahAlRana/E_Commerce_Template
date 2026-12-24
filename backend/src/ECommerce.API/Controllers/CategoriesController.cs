using Microsoft.AspNetCore.OutputCaching;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Categories;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class CategoriesController : ControllerBase
{
    private readonly ICategoryService _svc;
    public CategoriesController(ICategoryService svc) => _svc = svc;

    [OutputCache(PolicyName = "catalog")]
    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] string? search = null, CancellationToken ct = default)
        => Ok(await _svc.GetAllAsync(page, pageSize, search, User.Can("products"), ct));

    /// <summary>The whole hierarchy as a nested tree. Shoppers see active categories; admins can ask for all.</summary>
    [OutputCache(PolicyName = "catalog")]
    [HttpGet("tree")]
    public async Task<IActionResult> Tree([FromQuery] bool includeInactive = false, CancellationToken ct = default)
        => Ok(await _svc.GetTreeAsync(includeInactive && User.Can("products"), ct));

    [Authorize(Policy = "perm:products")]
    [HttpPut("{id:guid}/move")]
    public async Task<IActionResult> Move(Guid id, MoveCategoryRequest request, CancellationToken ct = default)
    {
        var r = await _svc.MoveAsync(id, request.ParentCategoryId, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [OutputCache(PolicyName = "catalog")]
    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(Guid id, CancellationToken ct = default)
    {
        var r = await _svc.GetByIdAsync(id, ct);
        return r == null || (!r.IsActive && !User.Can("products")) ? NotFound() : Ok(r);
    }

    [Authorize(Policy = "perm:products")]
    [HttpPost]
    public async Task<IActionResult> Create(CreateCategoryRequest request, CancellationToken ct = default)
        => Ok(await _svc.CreateAsync(request, ct));

    [Authorize(Policy = "perm:products")]
    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, UpdateCategoryRequest request, CancellationToken ct = default)
    {
        var r = await _svc.UpdateAsync(id, request, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [Authorize(Policy = "perm:products")]
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct = default)
        => (await _svc.DeleteAsync(id, ct)) ? NoContent() : NotFound();
}
