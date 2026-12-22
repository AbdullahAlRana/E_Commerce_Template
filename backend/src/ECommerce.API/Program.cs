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

builder.Services.AddControllers(options => options.Filters.Add<ECommerce.API.Filters.PagingFilter>());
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
        OnTokenValidated = async context =>
        {
            var userId = context.Principal?.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
                ?? context.Principal?.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
            var stamp = context.Principal?.FindFirst(ECommerce.Infrastructure.Services.JwtTokenService.SecurityStampClaim)?.Value;
            var users = context.HttpContext.RequestServices.GetRequiredService<UserManager<ApplicationUser>>();
            var user = userId == null ? null : await users.FindByIdAsync(userId);
            if (user == null || !user.IsActive || stamp == null || stamp != user.SecurityStamp)
                context.Fail("This session is no longer valid.");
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
});

builder.Services.AddCors(o => o.AddPolicy("cors", p => p.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

builder.Services.AddHealthChecks().AddCheck<ECommerce.API.Health.DatabaseHealthCheck>("database");
builder.Services.AddHostedService<ECommerce.API.InsightsCleanup>();
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);

var app = builder.Build();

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
        app.Logger.LogError(exception, "An unhandled request error occurred.");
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
        if (app.Environment.IsDevelopment())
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
app.UseStaticFiles();
var uploadsPath = Path.Combine(builder.Environment.WebRootPath ?? Path.Combine(builder.Environment.ContentRootPath, "wwwroot"), "uploads");
Directory.CreateDirectory(uploadsPath);
app.UseStaticFiles(new StaticFileOptions { FileProvider = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(uploadsPath), RequestPath = "/uploads" });

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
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
