using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ECommerce.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddSessionsAndSingleBags : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Reviews_ProductId",
                table: "Reviews");

            migrationBuilder.CreateTable(
                name: "UserSessions",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<string>(type: "text", nullable: false),
                    TokenHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    SecurityStamp = table.Column<string>(type: "text", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    ExpiresAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UserSessions", x => x.Id);
                    table.ForeignKey(
                        name: "FK_UserSessions_AspNetUsers_UserId",
                        column: x => x.UserId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            // Everybody who is signed in stays signed in.
            migrationBuilder.Sql("""
                INSERT INTO "UserSessions" ("Id", "UserId", "TokenHash", "SecurityStamp", "CreatedAt", "ExpiresAt")
                SELECT gen_random_uuid(), "Id", encode(sha256(convert_to("RefreshToken", 'UTF8')), 'hex'), coalesce("SecurityStamp", ''), now(), "RefreshTokenExpiry"
                FROM "AspNetUsers" WHERE "RefreshToken" IS NOT NULL AND "RefreshTokenExpiry" > now()
                """);

            migrationBuilder.DropColumn(
                name: "RefreshToken",
                table: "AspNetUsers");

            migrationBuilder.DropColumn(
                name: "RefreshTokenExpiry",
                table: "AspNetUsers");

            // A customer with several bags keeps the first, with everything that was in the others.
            migrationBuilder.Sql("""
                CREATE TEMP TABLE bag_merge ON COMMIT DROP AS
                    SELECT "Id" AS id, first_value("Id") OVER (PARTITION BY "UserId" ORDER BY "CreatedAt", "Id") AS keep FROM "Carts" WHERE NOT "IsDeleted";
                UPDATE "CartItems" i SET "CartId" = m.keep FROM bag_merge m WHERE i."CartId" = m.id AND m.id <> m.keep
                    AND NOT EXISTS (SELECT 1 FROM "CartItems" k WHERE k."CartId" = m.keep AND k."ProductId" = i."ProductId" AND k."VariantId" IS NOT DISTINCT FROM i."VariantId");
                DELETE FROM "CartItems" i USING bag_merge m WHERE i."CartId" = m.id AND m.id <> m.keep;
                DELETE FROM "Carts" c USING bag_merge m WHERE c."Id" = m.id AND m.id <> m.keep;
                """);
            // Of several reviews of one product by one person, the latest counts.
            migrationBuilder.Sql("""
                CREATE TEMP TABLE old_reviews ON COMMIT DROP AS
                    SELECT "Id" AS id, "ProductId" AS product FROM (SELECT "Id", "ProductId", row_number() OVER (PARTITION BY "ProductId", "UserId" ORDER BY "CreatedAt" DESC, "Id") AS n FROM "Reviews" WHERE NOT "IsDeleted") r WHERE n > 1;
                UPDATE "Reviews" SET "IsDeleted" = true, "UpdatedAt" = now() WHERE "Id" IN (SELECT id FROM old_reviews);
                UPDATE "Products" p SET "ReviewCount" = r.n, "AverageRating" = r.a
                    FROM (SELECT "ProductId", count(*) AS n, avg("Rating") AS a FROM "Reviews" WHERE NOT "IsDeleted" GROUP BY "ProductId") r
                    WHERE p."Id" = r."ProductId" AND p."Id" IN (SELECT product FROM old_reviews);
                """);

            migrationBuilder.CreateIndex(
                name: "IX_Reviews_ProductId_UserId",
                table: "Reviews",
                columns: new[] { "ProductId", "UserId" },
                unique: true,
                filter: "\"IsDeleted\" = false");

            migrationBuilder.CreateIndex(
                name: "IX_Carts_UserId",
                table: "Carts",
                column: "UserId",
                unique: true,
                filter: "\"IsDeleted\" = false");

            migrationBuilder.CreateIndex(
                name: "IX_UserSessions_TokenHash",
                table: "UserSessions",
                column: "TokenHash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_UserSessions_UserId",
                table: "UserSessions",
                column: "UserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "UserSessions");

            migrationBuilder.DropIndex(
                name: "IX_Reviews_ProductId_UserId",
                table: "Reviews");

            migrationBuilder.DropIndex(
                name: "IX_Carts_UserId",
                table: "Carts");

            migrationBuilder.AddColumn<string>(
                name: "RefreshToken",
                table: "AspNetUsers",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "RefreshTokenExpiry",
                table: "AspNetUsers",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Reviews_ProductId",
                table: "Reviews",
                column: "ProductId");
        }
    }
}
