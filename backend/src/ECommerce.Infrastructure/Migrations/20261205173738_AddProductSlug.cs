using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ECommerce.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddProductSlug : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Slug",
                table: "Products",
                type: "character varying(120)",
                maxLength: 120,
                nullable: false,
                defaultValue: "");

            // Give existing products a slug from their name before the unique index is created:
            // lower-case, runs of anything else become "-", trimmed, at most 100 chars;
            // names with no letters or digits fall back to "product-<id>", and duplicates get -2, -3…
            migrationBuilder.Sql("""
                UPDATE "Products"
                SET "Slug" = left(trim(both '-' from regexp_replace(lower("Name"), '[^a-z0-9]+', '-', 'g')), 100);
                UPDATE "Products" SET "Slug" = 'product-' || left(replace("Id"::text, '-', ''), 8) WHERE "Slug" = '';
                WITH ranked AS (
                    SELECT "Id", row_number() OVER (PARTITION BY "Slug" ORDER BY "CreatedAt", "Id") AS rn FROM "Products"
                )
                UPDATE "Products" p SET "Slug" = p."Slug" || '-' || ranked.rn
                FROM ranked WHERE p."Id" = ranked."Id" AND ranked.rn > 1;
                """);

            migrationBuilder.CreateIndex(
                name: "IX_Products_Slug",
                table: "Products",
                column: "Slug",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Products_Slug",
                table: "Products");

            migrationBuilder.DropColumn(
                name: "Slug",
                table: "Products");
        }
    }
}
