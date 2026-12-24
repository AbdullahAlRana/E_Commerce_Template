using ECommerce.Application.Common;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/inventory")]
[Authorize(Policy = "perm:products")]
public sealed class InventoryController(InventoryService stock) : ControllerBase
{
    [HttpGet("movements")]
    public async Task<IActionResult> Movements([FromQuery] int page = 1, [FromQuery] int pageSize = 30, [FromQuery] Guid? productId = null, [FromQuery] StockReason? reason = null, CancellationToken ct = default) => Ok(await stock.GetMovementsAsync(page, pageSize, productId, reason, ct));
    [HttpGet("low")]
    public async Task<IActionResult> Low(CancellationToken ct) => Ok(await stock.GetLowAsync(ct));
    [HttpPost("adjust")]
    public async Task<IActionResult> Adjust(AdjustStockRequest r, CancellationToken ct) { await stock.AdjustAsync(r, User.Id()!, ct); return NoContent(); }

    [HttpGet("suppliers")]
    public async Task<IActionResult> Suppliers(CancellationToken ct) => Ok(await stock.GetSuppliersAsync(ct));
    [HttpPost("suppliers")]
    public async Task<IActionResult> AddSupplier(SupplierDto r, CancellationToken ct) => Ok(await stock.SaveSupplierAsync(null, r, ct));
    [HttpPut("suppliers/{id:guid}")]
    public async Task<IActionResult> UpdateSupplier(Guid id, SupplierDto r, CancellationToken ct) => await stock.SaveSupplierAsync(id, r, ct) is { } s ? Ok(s) : NotFound();
    [HttpDelete("suppliers/{id:guid}")]
    public async Task<IActionResult> DeleteSupplier(Guid id, CancellationToken ct) => await stock.DeleteSupplierAsync(id, ct) ? NoContent() : NotFound();

    [HttpGet("purchase-orders")]
    public async Task<IActionResult> Purchases([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] PurchaseOrderStatus? status = null, CancellationToken ct = default) => Ok(await stock.GetPurchasesAsync(page, pageSize, status, ct));
    [HttpPost("purchase-orders")]
    public async Task<IActionResult> AddPurchase(PurchaseOrderRequest r, CancellationToken ct) => Ok(await stock.SavePurchaseAsync(null, r, User.Id()!, ct));
    [HttpPut("purchase-orders/{id:guid}")]
    public async Task<IActionResult> UpdatePurchase(Guid id, PurchaseOrderRequest r, CancellationToken ct) => await stock.SavePurchaseAsync(id, r, User.Id()!, ct) is { } p ? Ok(p) : NotFound();
    [HttpPut("purchase-orders/{id:guid}/status")]
    public async Task<IActionResult> SetPurchaseStatus(Guid id, [FromQuery] PurchaseOrderStatus status, CancellationToken ct) => await stock.SetPurchaseStatusAsync(id, status, ct) is { } p ? Ok(p) : NotFound();
    [HttpPost("purchase-orders/{id:guid}/receive")]
    public async Task<IActionResult> Receive(Guid id, ReceiveRequest r, CancellationToken ct) => await stock.ReceiveAsync(id, r, User.Id()!, ct) is { } p ? Ok(p) : NotFound();
}
