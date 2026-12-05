using System.ComponentModel.DataAnnotations;

namespace ECommerce.Application.DTOs.Auth;

public class RegisterRequest
{
    [Required, EmailAddress, MaxLength(256)] public string Email { get; set; } = string.Empty;
    [Required, MinLength(10), MaxLength(128)] public string Password { get; set; } = string.Empty;
    [MaxLength(2048)] public string? ReturnUrl { get; set; }
    [Required, MaxLength(100)] public string FirstName { get; set; } = string.Empty;
    [Required, MaxLength(100)] public string LastName { get; set; } = string.Empty;
    [RegularExpression(@"^\+[1-9]\d{7,14}$", ErrorMessage = "Use an international phone number with its country code.")]
    public string? Phone { get; set; }
}

public class LoginRequest
{
    [Required, EmailAddress, MaxLength(256)] public string Email { get; set; } = string.Empty;
    [Required, MaxLength(128)] public string Password { get; set; } = string.Empty;
}

public class RegistrationResponse
{
    public string Email { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
}

public class AuthResponse
{
    public string AccessToken { get; set; } = string.Empty;
    public string RefreshToken { get; set; } = string.Empty;
    public DateTime ExpiresAt { get; set; }
    public UserInfo User { get; set; } = null!;
}

public class UserInfo
{
    public string Id { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public bool PhoneNumberConfirmed { get; set; }
    public IList<string> Roles { get; set; } = new List<string>();
}

public class RefreshRequest { [Required] public string RefreshToken { get; set; } = string.Empty; }

public class EmailTokenRequest { [Required, EmailAddress] public string Email { get; set; } = string.Empty; [Required] public string Token { get; set; } = string.Empty; }
public class ForgotPasswordRequest { [Required, EmailAddress] public string Email { get; set; } = string.Empty; [MaxLength(2048)] public string? ReturnUrl { get; set; } }
public class ResetPasswordRequest : EmailTokenRequest { [Required, MinLength(10), MaxLength(128)] public string NewPassword { get; set; } = string.Empty; }
public class PhoneRequest { [Required, RegularExpression(@"^\+[1-9]\d{7,14}$")] public string PhoneNumber { get; set; } = string.Empty; }
public class PhoneLoginRequest : PhoneRequest { [Required, StringLength(10, MinimumLength = 4)] public string Code { get; set; } = string.Empty; }
public class PhoneVerificationRequest : PhoneRequest { [Required, StringLength(10, MinimumLength = 4)] public string Code { get; set; } = string.Empty; }

public class AuthMethodsResponse
{
    public bool EmailPassword { get; set; } = true;
    public bool PhoneLogin { get; set; }
    public bool Google { get; set; }
    public bool Facebook { get; set; }
}
