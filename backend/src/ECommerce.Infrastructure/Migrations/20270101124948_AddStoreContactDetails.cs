using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ECommerce.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddStoreContactDetails : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Address",
                table: "StoreSettings",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Facebook",
                table: "StoreSettings",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Instagram",
                table: "StoreSettings",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "LegalName",
                table: "StoreSettings",
                type: "character varying(120)",
                maxLength: 120,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Pinterest",
                table: "StoreSettings",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SupportEmail",
                table: "StoreSettings",
                type: "character varying(256)",
                maxLength: 256,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SupportHours",
                table: "StoreSettings",
                type: "character varying(80)",
                maxLength: 80,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SupportPhone",
                table: "StoreSettings",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "TikTok",
                table: "StoreSettings",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.UpdateData(
                table: "StoreSettings",
                keyColumn: "Id",
                keyValue: 1,
                columns: new[] { "Address", "Facebook", "Instagram", "LegalName", "Pinterest", "SupportEmail", "SupportHours", "SupportPhone", "TikTok" },
                values: new object[] { null, null, null, null, null, null, null, null, null });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Address",
                table: "StoreSettings");

            migrationBuilder.DropColumn(
                name: "Facebook",
                table: "StoreSettings");

            migrationBuilder.DropColumn(
                name: "Instagram",
                table: "StoreSettings");

            migrationBuilder.DropColumn(
                name: "LegalName",
                table: "StoreSettings");

            migrationBuilder.DropColumn(
                name: "Pinterest",
                table: "StoreSettings");

            migrationBuilder.DropColumn(
                name: "SupportEmail",
                table: "StoreSettings");

            migrationBuilder.DropColumn(
                name: "SupportHours",
                table: "StoreSettings");

            migrationBuilder.DropColumn(
                name: "SupportPhone",
                table: "StoreSettings");

            migrationBuilder.DropColumn(
                name: "TikTok",
                table: "StoreSettings");
        }
    }
}
