using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Enums;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

/// <summary>Used until a gateway is configured: checkout then offers cash on delivery only.</summary>
public sealed class NoPaymentGateway : IPaymentGateway
{
    public string Name => "None";
    public bool Enabled => false;
    public bool Test => false;
    public Task<string> StartAsync(GatewayCharge charge, CancellationToken ct = default) => throw new InvalidOperationException("Online payment isn’t available right now.");
    public Task<GatewayCheck> CheckAsync(string transactionId, string? validationId, CancellationToken ct = default) => Task.FromResult(new GatewayCheck(GatewayState.Unknown));
    public Task<GatewayRefund> RefundAsync(string bankTransactionId, decimal amount, string reason, string refundId, CancellationToken ct = default) => Task.FromResult(new GatewayRefund(OnlineRefundStatus.Failed, null, "No payment gateway is set up."));
    public Task<GatewayRefund> CheckRefundAsync(string reference, CancellationToken ct = default) => Task.FromResult(new GatewayRefund(OnlineRefundStatus.Processing));
}

/// <summary>Development only: a pretend gateway with its own page (PaymentsController), so the whole flow can be tried without a merchant account. Forgets everything on restart.</summary>
public sealed class TestPaymentGateway(string apiUrl) : IPaymentGateway
{
    private readonly ConcurrentDictionary<string, (GatewayCharge Charge, bool? Paid)> _charges = new();
    public string Name => "Test";
    public bool Enabled => true;
    public bool Test => true;
    public GatewayCharge? Find(string transactionId) => _charges.TryGetValue(transactionId, out var c) ? c.Charge : null;
    public void Finish(string transactionId, bool paid) { if (_charges.TryGetValue(transactionId, out var c) && c.Paid != true) _charges[transactionId] = (c.Charge, paid); }
    public Task<string> StartAsync(GatewayCharge charge, CancellationToken ct = default) { _charges[charge.TransactionId] = (charge, null); return Task.FromResult($"{apiUrl}/api/payments/test/{charge.TransactionId}"); }
    public Task<GatewayCheck> CheckAsync(string transactionId, string? validationId, CancellationToken ct = default)
        => Task.FromResult(_charges.TryGetValue(transactionId, out var c) && c.Paid == true
            ? new GatewayCheck(GatewayState.Paid, transactionId, c.Charge.Amount, c.Charge.Currency, "TEST" + transactionId[..8], "Test payment")
            : new GatewayCheck(GatewayState.NotPaid));
    public Task<GatewayRefund> RefundAsync(string bankTransactionId, decimal amount, string reason, string refundId, CancellationToken ct = default) => Task.FromResult(new GatewayRefund(OnlineRefundStatus.Done, "REF" + refundId[..8]));
    public Task<GatewayRefund> CheckRefundAsync(string reference, CancellationToken ct = default) => Task.FromResult(new GatewayRefund(OnlineRefundStatus.Done, reference));
}

public sealed record SslCommerzOptions(string StoreId, string StorePassword, bool Live, string ApiUrl);

/// <summary>SSLCommerz hosted checkout (v4): bKash, Nagad, cards and internet banking. Field names follow SSLCommerz's own client libraries.</summary>
public sealed class SslCommerzGateway(HttpClient http, SslCommerzOptions options, ILogger<SslCommerzGateway> log) : IPaymentGateway
{
    private readonly string _host = options.Live ? "https://securepay.sslcommerz.com" : "https://sandbox.sslcommerz.com";
    public string Name => "SSLCommerz";
    public bool Enabled => true;
    public bool Test => !options.Live;

    public async Task<string> StartAsync(GatewayCharge c, CancellationToken ct = default)
    {
        static string Cut(string? v, int max, string fallback = "N/A") { v = string.IsNullOrWhiteSpace(v) ? fallback : v.Trim(); return v.Length <= max ? v : v[..max]; }
        var back = $"{options.ApiUrl}/api/payments";
        var form = new Dictionary<string, string>
        {
            ["store_id"] = options.StoreId, ["store_passwd"] = options.StorePassword,
            ["tran_id"] = c.TransactionId, ["total_amount"] = Money(c.Amount), ["currency"] = c.Currency,
            ["success_url"] = $"{back}/return/success", ["fail_url"] = $"{back}/return/failed", ["cancel_url"] = $"{back}/return/cancelled", ["ipn_url"] = $"{back}/ipn",
            ["emi_option"] = "0", ["shipping_method"] = "Courier", ["num_of_item"] = c.Units.ToString(CultureInfo.InvariantCulture),
            ["product_name"] = Cut($"Order {c.OrderNumber}", 100), ["product_category"] = "General", ["product_profile"] = "physical-goods",
            ["cus_name"] = Cut(c.Name, 50), ["cus_email"] = Cut(c.Email, 50), ["cus_phone"] = Cut(c.Phone, 20), ["cus_add1"] = Cut(c.Street, 50), ["cus_city"] = Cut(c.City, 50),
            ["cus_state"] = Cut(c.State, 50), ["cus_postcode"] = Cut(c.PostalCode, 30), ["cus_country"] = Cut(c.Country, 50),
            ["ship_name"] = Cut(c.Name, 50), ["ship_add1"] = Cut(c.Street, 50), ["ship_city"] = Cut(c.City, 50), ["ship_state"] = Cut(c.State, 50), ["ship_postcode"] = Cut(c.PostalCode, 50), ["ship_country"] = Cut(c.Country, 50)
        };
        JsonElement? answer = null;
        try
        {
            using var response = await http.PostAsync($"{_host}/gwprocess/v4/api.php", new FormUrlEncodedContent(form), ct);
            if (response.IsSuccessStatusCode) answer = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct)).RootElement;
        }
        catch (Exception e) when (IsOutage(e, ct)) { log.LogWarning("SSLCommerz could not be reached to start a payment: {Error}", e.GetType().Name); }
        var url = Text(answer, "GatewayPageURL");
        if (Text(answer, "status").Equals("SUCCESS", StringComparison.OrdinalIgnoreCase) && Uri.TryCreate(url, UriKind.Absolute, out var page) && page.Scheme == Uri.UriSchemeHttps) return url;
        if (answer != null) log.LogWarning("SSLCommerz refused to start payment {TransactionId}: {Reason}", c.TransactionId, Text(answer, "failedreason"));
        throw new InvalidOperationException("The payment page couldn’t be opened. Please try again in a moment.");
    }

    public async Task<GatewayCheck> CheckAsync(string transactionId, string? validationId, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(validationId))
        {
            var found = await GetAsync("merchantTransIDvalidationAPI.php", $"tran_id={Uri.EscapeDataString(transactionId)}", ct);
            if (!Connected(found)) return new(GatewayState.Unknown);
            if (found!.Value.TryGetProperty("element", out var list) && list.ValueKind == JsonValueKind.Array)
                validationId = list.EnumerateArray().Where(e => IsPaid(Text(e, "status"))).Select(e => Text(e, "val_id")).FirstOrDefault(v => v != "");
            if (string.IsNullOrWhiteSpace(validationId)) return new(GatewayState.NotPaid);
        }
        var r = await GetAsync("validationserverAPI.php", $"val_id={Uri.EscapeDataString(validationId)}", ct);
        if (!Connected(r)) return new(GatewayState.Unknown);
        if (!IsPaid(Text(r, "status"))) return new(GatewayState.NotPaid);
        // "amount" is always in BDT; the currency_* pair holds what the store asked for.
        var asked = Text(r, "currency_type");
        var bdt = asked is "" or "BDT";
        return new(GatewayState.Paid, Text(r, "tran_id"), Number(r, bdt ? "amount" : "currency_amount"), bdt ? "BDT" : asked, Text(r, "bank_tran_id"), Text(r, "card_type"), Text(r, "risk_level") == "1");
    }

    public async Task<GatewayRefund> RefundAsync(string bankTransactionId, decimal amount, string reason, string refundId, CancellationToken ct = default)
    {
        var id = Uri.EscapeDataString(refundId);
        var r = await GetAsync("merchantTransIDvalidationAPI.php", $"refund_amount={Money(amount)}&refund_remarks={Uri.EscapeDataString(reason)}&bank_tran_id={Uri.EscapeDataString(bankTransactionId)}&refund_trans_id={id}&refe_id={id}", ct);
        // No readable answer: the refund may have gone through, so it must not be sent again blindly.
        if (r == null) return new(OnlineRefundStatus.Requested, null, "The gateway didn’t answer. Look this refund up in the gateway’s panel before you try again.");
        if (!Connected(r)) return new(OnlineRefundStatus.Failed, null, $"The gateway refused the request ({Text(r, "APIConnect")}).");
        return Refund(r, "success");
    }

    public async Task<GatewayRefund> CheckRefundAsync(string reference, CancellationToken ct = default)
    {
        var r = await GetAsync("merchantTransIDvalidationAPI.php", $"refund_ref_id={Uri.EscapeDataString(reference)}", ct);
        return Connected(r) ? Refund(r, "refunded") : new(OnlineRefundStatus.Processing, reference);
    }

    private static GatewayRefund Refund(JsonElement? r, string accepted)
    {
        var status = Text(r, "status").ToLowerInvariant(); var reference = Text(r, "refund_ref_id") is { Length: > 0 } x ? x : null;
        // An accepted request has only been queued. It is done when the refund query says "refunded".
        if (status == "refunded") return new(OnlineRefundStatus.Done, reference);
        if (status is "failed" or "cancelled") return new(OnlineRefundStatus.Failed, reference, Text(r, "errorReason") is { Length: > 0 } e ? e : "The gateway declined the refund.");
        if (status == "processing" || status == accepted) return new(OnlineRefundStatus.Processing, reference);
        return new(OnlineRefundStatus.Requested, reference, "The gateway’s answer was unclear. Look this refund up in the gateway’s panel.");
    }

    /// <summary>Null when there is no readable answer. The password travels in the address, so the address is never logged.</summary>
    private async Task<JsonElement?> GetAsync(string path, string query, CancellationToken ct)
    {
        try
        {
            using var response = await http.GetAsync($"{_host}/validator/api/{path}?{query}&store_id={Uri.EscapeDataString(options.StoreId)}&store_passwd={Uri.EscapeDataString(options.StorePassword)}&v=1&format=json", ct);
            if (!response.IsSuccessStatusCode) { log.LogWarning("SSLCommerz answered {Status} on {Path}.", (int)response.StatusCode, path); return null; }
            return JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct)).RootElement;
        }
        catch (Exception e) when (IsOutage(e, ct)) { log.LogWarning("SSLCommerz could not be reached on {Path}: {Error}", path, e.GetType().Name); return null; }
    }

    private static bool IsOutage(Exception e, CancellationToken ct) => e is HttpRequestException or JsonException || (e is OperationCanceledException && !ct.IsCancellationRequested);
    private static bool Connected(JsonElement? r) => Text(r, "APIConnect").Equals("DONE", StringComparison.OrdinalIgnoreCase);
    private static bool IsPaid(string status) => status is "VALID" or "VALIDATED";
    private static string Money(decimal v) => v.ToString("0.00", CultureInfo.InvariantCulture);
    private static string Text(JsonElement? r, string name) => r is { ValueKind: JsonValueKind.Object } o && o.TryGetProperty(name, out var v) ? v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : v.ValueKind == JsonValueKind.Null ? "" : v.GetRawText() : "";
    private static decimal Number(JsonElement? r, string name) => decimal.TryParse(Text(r, name), NumberStyles.Number, CultureInfo.InvariantCulture, out var v) ? v : 0;
}
