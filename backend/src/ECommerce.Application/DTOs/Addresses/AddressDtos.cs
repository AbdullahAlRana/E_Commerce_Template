using System.ComponentModel.DataAnnotations;

namespace ECommerce.Application.DTOs.Addresses;

public class AddressDto
{
    public Guid Id { get; set; }
    [Required(ErrorMessage = "Enter a name."), StringLength(300)] public string FullName { get; set; } = string.Empty;
    [Required(ErrorMessage = "Enter a phone number."), StringLength(300)] public string Phone { get; set; } = string.Empty;
    [Required(ErrorMessage = "Enter a street address."), StringLength(300)] public string Street { get; set; } = string.Empty;
    [Required(ErrorMessage = "Enter a city."), StringLength(300)] public string City { get; set; } = string.Empty;
    [StringLength(300)] public string State { get; set; } = string.Empty;
    [StringLength(300)] public string ZipCode { get; set; } = string.Empty;
    [Required(ErrorMessage = "Enter a country."), StringLength(300)] public string Country { get; set; } = string.Empty;
    public bool IsDefault { get; set; }
}

public class CreateAddressRequest : AddressDto { }