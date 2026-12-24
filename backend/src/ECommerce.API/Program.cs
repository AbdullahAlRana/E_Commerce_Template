using ECommerce.Application;
using ECommerce.Infrastructure;
using ECommerce.Infrastructure.Identity;
using ECommerce.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.AspNetCore.Authentication.Facebook;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi;

using System.Text;
using System.Security.Claims;
using System.Threading.RateLimiting;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Infrastructure.Services;
using Microsoft.AspNetCore.HttpOverrides;
using ECommerce.Application.Common;
using Microsoft.AspNetCore.RateLimiting;

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
if (string.IsNullOrWhiteSpace(connectionString))
    throw new InvalidOperationException("Configure ConnectionStrings:DefaultConnection before starting the API.");

var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? Array.Empty<string>();
if (builder.Environment.IsProduction() && origins.Length == 0)
    throw new InvalidOperationException("Configure at least one Cors:Origins entry before starting the API in Production.");

var frontendOrigin = builder.Configuration["Authentication:FrontendOrigin"] ?? origins.FirstOrDefault();
var socialSignInConfigured = (!string.IsNullOrWhiteSpace(builder.Configuration["Authentication:Google:ClientId"])
        && !string.IsNullOrWhiteSpace(builder.Configuration["Authentication:Google:ClientSecret"]))
    || (!string.IsNullOrWhiteSpace(builder.Configuration["Authentication:Facebook:AppId"])
        && !string.IsNullOrWhiteSpace(builder.Configuration["Authentication:Facebook:AppSecret"]));
if (socialSignInConfigured && (!Uri.TryCreate(frontendOrigin, UriKind.Absolute, out var frontendUri)
        || (builder.Environment.IsProduction() && frontendUri.Scheme != Uri.UriSchemeHttps)
        || !origins.Contains(frontendUri.GetLeftPart(UriPartial.Authority), StringComparer.OrdinalIgnoreCase)))
    throw new InvalidOperationException("Configure Authentication:FrontendOrigin as an HTTPS origin included in Cors:Origins before enabling social sign-in.");

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);

var emailProvider = builder.Configuration["Email:Provider"] ?? (builder.Environment.IsDevelopment() ? "Console" : "");
if (emailProvider.Equals("Console", StringComparison.OrdinalIgnoreCase) && builder.Environment.IsDevelopment())
    builder.Services.AddScoped<IEmailSender, ConsoleEmailSender>();
else if (emailProvider.Equals("Smtp", StringComparison.OrdinalIgnoreCase))
{
    if (string.IsNullOrWhiteSpace(builder.Configuration["Email:Smtp:Host"])
        || string.IsNullOrWhiteSpace(builder.Configuration["Email:Smtp:FromAddress"]))
        throw new InvalidOperationException("Configure Email:Smtp:Host and Email:Smtp:FromAddress before starting the API with SMTP email.");
    builder.Services.AddScoped<IEmailSender, SmtpEmailSender>();
}
else
    throw new InvalidOperationException("Email:Provider must be Smtp in production or Console in Development.");

var smsProvider = builder.Configuration["Sms:Provider"] ?? (builder.Environment.IsDevelopment() ? "Console" : "Disabled");
if (smsProvider.Equals("Console", StringComparison.OrdinalIgnoreCase) && builder.Environment.IsDevelopment())
    builder.Services.AddScoped<ISmsSender, ConsoleSmsSender>();
else if (smsProvider.Equals("Twilio", StringComparison.OrdinalIgnoreCase))
{
    if (string.IsNullOrWhiteSpace(builder.Configuration["Sms:Twilio:AccountSid"])
        || string.IsNullOrWhiteSpace(builder.Configuration["Sms:Twilio:AuthToken"])
        || string.IsNullOrWhiteSpace(builder.Configuration["Sms:Twilio:FromNumber"]))
        throw new InvalidOperationException("Configure Sms:Twilio:AccountSid, AuthToken, and FromNumber before starting the API with Twilio SMS.");
    builder.Services.AddHttpClient();
    builder.Services.AddScoped<ISmsSender, TwilioSmsSender>();
}
else if (smsProvider.Equals("Disabled", StringComparison.OrdinalIgnoreCase))
    builder.Services.AddScoped<ISmsSender, DisabledSmsSender>();
else
    throw new InvalidOperationException("Sms:Provider must be Twilio, or Console in Development.");

var phoneLoginEnabled = bool.TryParse(builder.Configuration["Authentication:PhoneLoginEnabled"], out var configuredPhoneLogin) && configuredPhoneLogin;
if (phoneLoginEnabled && smsProvider.Equals("Disabled", StringComparison.OrdinalIgnoreCase))
    throw new InvalidOperationException("Configure an SMS provider before enabling Authentication:PhoneLoginEnabled.");

// Online payment is off until a provider is chosen. "Test" shows a pretend payment page and works only in Development.
var paymentProvider = builder.Configuration["Payments:Provider"] ?? "";
var paymentApiUrl = (builder.Configuration["Payments:ApiUrl"] ?? "").TrimEnd('/');
if (paymentProvider.Equals("SslCommerz", StringComparison.OrdinalIgnoreCase))
{
    var ssl = new SslCommerzOptions(builder.Configuration["Payments:SslCommerz:StoreId"] ?? "", builder.Configuration["Payments:SslCommerz:StorePassword"] ?? "", builder.Configuration.GetValue<bool>("Payments:SslCommerz:Live"), paymentApiUrl);
    if (string.IsNullOrWhiteSpace(ssl.StoreId) || string.IsNullOrWhiteSpace(ssl.StorePassword))
        throw new InvalidOperationException("Configure Payments:SslCommerz:StoreId and StorePassword before starting the API with SSLCommerz.");
    if (!Uri.TryCreate(paymentApiUrl, UriKind.Absolute, out var apiUri) || (builder.Environment.IsProduction() && apiUri.Scheme != Uri.UriSchemeHttps))
        throw new InvalidOperationException("Configure Payments:ApiUrl as the public HTTPS address of this API, so the payment gateway can report back.");
    builder.Services.AddSingleton(ssl);
    // No request logging: the gateway expects the store password in the address.
    builder.Services.AddHttpClient<IPaymentGateway, SslCommerzGateway>(c => c.Timeout = TimeSpan.FromSeconds(20)).RemoveAllLoggers();
}
else if (paymentProvider.Equals("Test", StringComparison.OrdinalIgnoreCase) && builder.Environment.IsDevelopment())
    builder.Services.AddSingleton<IPaymentGateway>(new TestPaymentGateway(paymentApiUrl == "" ? "http://localhost:5062" : paymentApiUrl));
else if (paymentProvider == "")
    builder.Services.AddSingleton<IPaymentGateway, NoPaymentGateway>();
else
    throw new InvalidOperationException("Payments:Provider must be SslCommerz, empty, or Test in Development.");

// Uploaded photos: on this server's disk, or in a bucket when there are several servers or the disk isn't kept.
var webRoot = builder.Environment.WebRootPath ?? Path.Combine(builder.Environment.ContentRootPath, "wwwroot");
var uploadsPath = Path.Combine(webRoot, "uploads");
var photoStore = builder.Configuration["Photos:Provider"] ?? "";
if (photoStore.Equals("S3", StringComparison.OrdinalIgnoreCase))
{
    string Need(string name) => builder.Configuration[$"Photos:S3:{name}"] is { Length: > 0 } v ? v : throw new InvalidOperationException($"Configure Photos:S3:{name} before starting the API with S3 photo storage.");
    var s3 = new Amazon.S3.AmazonS3Config { ForcePathStyle = builder.Configuration.GetValue<bool>("Photos:S3:PathStyle") };
    if (builder.Configuration["Photos:S3:Endpoint"] is { Length: > 0 } endpoint) { s3.ServiceURL = endpoint; s3.AuthenticationRegion = builder.Configuration["Photos:S3:Region"] ?? "auto"; }
    else s3.RegionEndpoint = Amazon.RegionEndpoint.GetBySystemName(Need("Region"));
    builder.Services.AddSingleton<IPhotoStore>(new S3PhotoStore(new Amazon.S3.AmazonS3Client(Need("AccessKey"), Need("SecretKey"), s3), Need("Bucket"), Need("PublicUrl")));
}
else if (photoStore == "" || photoStore.Equals("Local", StringComparison.OrdinalIgnoreCase)) builder.Services.AddSingleton<IPhotoStore>(new LocalPhotoStore(uploadsPath));
else throw new InvalidOperationException("Photos:Provider must be Local or S3.");

if ((builder.Configuration["Courier:Provider"] ?? "").Equals("Steadfast", StringComparison.OrdinalIgnoreCase))
{
    string Need(string name) => builder.Configuration[$"Courier:Steadfast:{name}"] is { Length: > 0 } v ? v : throw new InvalidOperationException($"Configure Courier:Steadfast:{name} before starting the API with Steadfast.");
    var (address, key, secret) = (Need("BaseUrl"), Need("ApiKey"), Need("SecretKey"));
    builder.Services.AddHttpClient<ICourier, SteadfastCourier>(c => { c.BaseAddress = new Uri(address.TrimEnd('/') + "/"); c.Timeout = TimeSpan.FromSeconds(20); c.DefaultRequestHeaders.Add("Api-Key", key); c.DefaultRequestHeaders.Add("Secret-Key", secret); });
}
else builder.Services.AddSingleton<ICourier, NoCourier>();

// Behind a reverse proxy every visitor would seem to have the proxy's address, and share its rate limits. Only listed proxies are believed.
var proxies = builder.Configuration.GetSection("Proxy:Trusted").Get<string[]>() ?? [];
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    foreach (var p in proxies) o.KnownIPNetworks.Add(System.Net.IPNetwork.Parse(p.Contains('/') ? p : p + (p.Contains(':') ? "/128" : "/32")));
});

var errorLog = new ErrorLogProvider();
builder.Services.AddSingleton(errorLog);
builder.Logging.AddProvider(errorLog);
builder.Services.AddScoped<ECommerce.API.ErrorAlerts>();
builder.Services.AddHostedService<ECommerce.API.ErrorSaver>();
builder.Services.AddHostedService<ECommerce.API.StoreJobs>();
// Product lists for visitors who aren't signed in. Emptied as soon as something in the catalogue changes.
builder.Services.AddOutputCache(o => o.AddPolicy("catalog", p => p.Expire(TimeSpan.FromSeconds(30)).Tag("catalog").SetVaryByHeader("Origin", "Accept-Encoding").SetVaryByQuery("*")));

builder.Services.AddControllers(options => { options.Filters.Add<ECommerce.API.Filters.PagingFilter>(); options.Filters.Add<ECommerce.API.Filters.AuditFilter>(); });
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("auth-sensitive", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 12, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
    options.AddPolicy("phone-code-request", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 4, Window = TimeSpan.FromMinutes(10), QueueLimit = 0, AutoReplenishment = true }));
    // Footer sign-up is anonymous: keep bots from using it to mail-bomb strangers.
    options.AddPolicy("newsletter", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(10), QueueLimit = 0, AutoReplenishment = true }));
    // Anonymous stock alerts and order look-ups: enough for a shopper, too slow for guessing.
    options.AddPolicy("shopper-request", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(10), QueueLimit = 0, AutoReplenishment = true }));
    // Orders without an account reserve stock, so they can't be placed in bulk.
    options.AddPolicy("guest-order", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(10), QueueLimit = 0, AutoReplenishment = true }));
    options.AddPolicy("error-report", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(10), QueueLimit = 0, AutoReplenishment = true }));
    // Each start opens a payment page at the gateway.
    options.AddPolicy("payment", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
    options.AddPolicy("chat", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 40, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
    // Open product pages check in a few times a minute, and many shoppers can share one address.
    options.AddPolicy("product-activity", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 1200, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
    options.AddPolicy("phone-code-verify", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 8, Window = TimeSpan.FromMinutes(10), QueueLimit = 0, AutoReplenishment = true }));
});

var jwtKey = builder.Configuration["Jwt:Key"];
if (string.IsNullOrWhiteSpace(jwtKey) || Encoding.UTF8.GetByteCount(jwtKey) < 32)
    throw new InvalidOperationException("Configure Jwt:Key with a secret of at least 32 bytes before starting the API.");
builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidIssuer = builder.Configuration["Jwt:Issuer"],
        ValidAudience = builder.Configuration["Jwt:Audience"],
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey))
    };
    // Reject tokens of deactivated users, and tokens issued before the security stamp last changed
    // (password change, "sign out other devices", admin sign-out, email change).
    options.Events = new JwtBearerEvents
    {
        // Browsers can't add headers to a WebSocket, so the live connection sends its token in the address.
        OnMessageReceived = context =>
        {
            if (context.Request.Path.StartsWithSegments("/api/live") && context.Request.Query["access_token"].FirstOrDefault() is { Length: > 0 } token) context.Token = token;
            return Task.CompletedTask;
        },
        OnTokenValidated = async context =>
        {
            var userId = context.Principal?.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
                ?? context.Principal?.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
            var stamp = context.Principal?.FindFirst(ECommerce.Infrastructure.Services.JwtTokenService.SecurityStampClaim)?.Value;
            var users = context.HttpContext.RequestServices.GetRequiredService<UserManager<ApplicationUser>>();
            var user = userId == null ? null : await users.FindByIdAsync(userId);
            if (user == null || !user.IsActive || stamp == null || stamp != user.SecurityStamp)
            {
                context.Fail("This session is no longer valid.");
                return;
            }
            // Read from the database, so taking a permission away works at once.
            if (context.Principal?.Identity is not ClaimsIdentity who || !context.Principal.IsStaff()) return;
            if (!user.TwoFactorEnabled && (await context.HttpContext.RequestServices.GetRequiredService<IStoreSettingsService>().GetAsync()).RequireStaffTwoStep)
                foreach (var role in who.FindAll(who.RoleClaimType).Where(r => r.Value is "Admin" or "Employee").ToList()) who.RemoveClaim(role);
            else foreach (var p in StaffPermissions.Of(who.FindAll(who.RoleClaimType).Select(r => r.Value), user.Permissions)) who.AddClaim(new Claim(StaffPermissions.ClaimType, p));
        }
    };
});

var externalAuthentication = builder.Services.AddAuthentication();
var googleClientId = builder.Configuration["Authentication:Google:ClientId"];
var googleClientSecret = builder.Configuration["Authentication:Google:ClientSecret"];
if (!string.IsNullOrWhiteSpace(googleClientId) && !string.IsNullOrWhiteSpace(googleClientSecret))
{
    externalAuthentication.AddGoogle(GoogleDefaults.AuthenticationScheme, options =>
    {
        options.ClientId = googleClientId;
        options.ClientSecret = googleClientSecret;
        options.SignInScheme = IdentityConstants.ExternalScheme;
        options.CallbackPath = "/api/auth/external/google-callback";
        options.ClaimActions.MapJsonKey("email_verified", "verified_email");
    });
}

var facebookAppId = builder.Configuration["Authentication:Facebook:AppId"];
var facebookAppSecret = builder.Configuration["Authentication:Facebook:AppSecret"];
if (!string.IsNullOrWhiteSpace(facebookAppId) && !string.IsNullOrWhiteSpace(facebookAppSecret))
{
    externalAuthentication.AddFacebook(FacebookDefaults.AuthenticationScheme, options =>
    {
        options.AppId = facebookAppId;
        options.AppSecret = facebookAppSecret;
        options.SignInScheme = IdentityConstants.ExternalScheme;
        options.CallbackPath = "/api/auth/external/facebook-callback";
        options.Scope.Add("email");
        options.AuthorizationEndpoint = "https://www.facebook.com/v27.0/dialog/oauth";
        options.TokenEndpoint = "https://graph.facebook.com/v27.0/oauth/access_token";
        options.UserInformationEndpoint = "https://graph.facebook.com/v27.0/me?fields=id,name,first_name,last_name,email";
    });
}

builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("Admin", p => p.RequireRole("Admin"));
    // Product photos, and pictures in newsletters.
    options.AddPolicy("photos", p => p.RequireAssertion(c => c.User.Can(StaffPermissions.Products) || c.User.Can(StaffPermissions.Marketing)));
    foreach (var permission in StaffPermissions.All) options.AddPolicy(StaffPermissions.Prefix + permission, p => p.RequireAssertion(c => c.User.Can(permission)));
});

builder.Services.AddCors(o => o.AddPolicy("cors", p => p.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

builder.Services.AddHealthChecks().AddCheck<ECommerce.API.Health.DatabaseHealthCheck>("database");
builder.Services.AddHostedService<ECommerce.API.InsightsCleanup>();
builder.Services.AddHostedService<ECommerce.API.StockAlertSender>();
builder.Services.AddHostedService<ECommerce.API.PaymentSweeper>();
builder.Services.AddSignalR(o => { o.MaximumReceiveMessageSize = 4 * 1024; o.MaximumParallelInvocationsPerClient = 1; });
builder.Services.AddSingleton<ECommerce.API.Live.LivePresence>();
builder.Services.AddSingleton<ILivePresence>(s => s.GetRequiredService<ECommerce.API.Live.LivePresence>());
builder.Services.AddHostedService<ECommerce.API.Live.StoreChangeListener>();
builder.Services.AddSingleton<ECommerce.API.Live.LiveSessionCheck>();
builder.Services.AddHostedService(s => s.GetRequiredService<ECommerce.API.Live.LiveSessionCheck>());
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);

var app = builder.Build();

if (proxies.Length > 0) app.UseForwardedHeaders();

app.UseExceptionHandler(errorApp => errorApp.Run(async context =>
{
    var exception = context.Features.Get<Microsoft.AspNetCore.Diagnostics.IExceptionHandlerFeature>()?.Error;
    var statusCode = exception switch
    {
        UnauthorizedAccessException => StatusCodes.Status401Unauthorized,
        InvalidOperationException => StatusCodes.Status400BadRequest,
        _ => StatusCodes.Status500InternalServerError
    };
    if (statusCode == StatusCodes.Status500InternalServerError && exception != null)
        app.Logger.LogError(exception, "{Method} {Path} failed.", context.Request.Method, context.Request.Path);
    context.Response.StatusCode = statusCode;
    context.Response.ContentType = "application/json";
    var message = statusCode == StatusCodes.Status500InternalServerError ? "An unexpected error occurred." : exception?.Message;
    await context.Response.WriteAsJsonAsync(new { message }, context.RequestAborted);
}));

// Seed
using (var scope = app.Services.CreateScope())
{
    var services = scope.ServiceProvider;
    try
    {
        var db = services.GetRequiredService<AppDbContext>();
        if (app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("Database:MigrateOnStartup"))
            await db.Database.MigrateAsync();

        var roleManager = services.GetRequiredService<RoleManager<IdentityRole>>();
        var userManager = services.GetRequiredService<UserManager<ApplicationUser>>();
        foreach (var role in new[] { "Admin", "Employee", "Customer" })
        {
            if (!await roleManager.RoleExistsAsync(role))
            {
                var roleResult = await roleManager.CreateAsync(new IdentityRole(role));
                if (!roleResult.Succeeded)
                    throw new InvalidOperationException($"Role '{role}' could not be created: {string.Join(", ", roleResult.Errors.Select(error => error.Description))}");
            }
        }
        var adminEmail = builder.Configuration["Admin:Email"];
        var adminPassword = builder.Configuration["Admin:Password"];
        if (!string.IsNullOrWhiteSpace(adminEmail) && !string.IsNullOrWhiteSpace(adminPassword))
        {
            var admin = await userManager.FindByEmailAsync(adminEmail);
            if (admin == null)
            {
                admin = new ApplicationUser { UserName = adminEmail, Email = adminEmail, FirstName = "Admin", LastName = "User", EmailConfirmed = true };
                var result = await userManager.CreateAsync(admin, adminPassword);
                if (!result.Succeeded)
                    throw new InvalidOperationException($"Admin seed account could not be created: {string.Join(", ", result.Errors.Select(error => error.Description))}");
            }
            else if (app.Environment.IsDevelopment()
                && builder.Configuration.GetValue<bool>("Admin:ResetSeedPasswordOnStartup")
                && !await userManager.CheckPasswordAsync(admin, adminPassword))
            {
                // Development databases can outlive changes to the documented seed credentials.
                // Keep this opt-in and development-only so startup never resets real user passwords.
                var resetToken = await userManager.GeneratePasswordResetTokenAsync(admin);
                var resetResult = await userManager.ResetPasswordAsync(admin, resetToken, adminPassword);
                if (!resetResult.Succeeded)
                    throw new InvalidOperationException($"Development admin seed password could not be synchronized: {string.Join(", ", resetResult.Errors.Select(error => error.Description))}");
                await userManager.ResetAccessFailedCountAsync(admin);
                await userManager.SetLockoutEndDateAsync(admin, null);
            }

            if (!await userManager.IsInRoleAsync(admin, "Admin"))
            {
                var roleResult = await userManager.AddToRoleAsync(admin, "Admin");
                if (!roleResult.Succeeded)
                    throw new InvalidOperationException($"Admin seed role could not be assigned: {string.Join(", ", roleResult.Errors.Select(error => error.Description))}");
            }
        }
    }
    catch (Exception exception)
    {
        app.Logger.LogCritical(exception, "Database initialization failed while applying development migrations or seeding Identity.");
        throw new InvalidOperationException(
            "The PostgreSQL database could not be initialized. Start PostgreSQL, confirm that the 'ecommerce' database exists, and verify ConnectionStrings:DefaultConnection credentials.",
            exception);
    }
}

app.UseResponseCompression();
// Baseline security headers on every API response.
app.Use(async (context, next) =>
{
    var h = context.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["X-Frame-Options"] = "DENY";
    h["Referrer-Policy"] = "strict-origin-when-cross-origin";
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    await next();
});
if (!app.Environment.IsDevelopment()) app.UseHsts();
app.UseRouting();
app.UseCors("cors");
app.UseRateLimiter();
Directory.CreateDirectory(uploadsPath);
// Every photo has a name of its own and never changes, so browsers may keep it for good.
app.UseStaticFiles(new StaticFileOptions { OnPrepareResponse = c => c.Context.Response.Headers.CacheControl = "public, max-age=31536000, immutable", FileProvider = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(uploadsPath), RequestPath = "/uploads" });

app.UseAuthentication();
app.UseAuthorization();
app.UseOutputCache();

app.MapControllers();
// LiveSessionCheck closes connections of accounts that were blocked or signed out in the meantime.
app.MapHub<ECommerce.API.Live.StoreHub>("/api/live", o => o.CloseOnAuthenticationExpiration = true);
// Liveness/readiness for load balancers and uptime monitors: 200 when the database is reachable.
app.MapHealthChecks("/health", new Microsoft.AspNetCore.Diagnostics.HealthChecks.HealthCheckOptions
{
    ResponseWriter = async (context, report) =>
    {
        context.Response.ContentType = "application/json";
        await context.Response.WriteAsJsonAsync(new { status = report.Status.ToString(), checks = report.Entries.ToDictionary(e => e.Key, e => e.Value.Status.ToString()), durationMs = (int)report.TotalDuration.TotalMilliseconds });
    }
}).DisableRateLimiting();

app.Run();
