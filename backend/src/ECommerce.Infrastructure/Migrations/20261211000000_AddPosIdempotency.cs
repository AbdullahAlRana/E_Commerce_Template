using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using ECommerce.Infrastructure.Persistence;

#nullable disable

namespace ECommerce.Infrastructure.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261211000000_AddPosIdempotency")]
public partial class AddPosIdempotency : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "PosTransactionId",
            table: "Orders",
            type: "text",
            nullable: true);

        migrationBuilder.AddColumn<string>(name: "PosCustomerName", table: "Orders", type: "text", nullable: true);
        migrationBuilder.AddColumn<string>(name: "PosCustomerEmail", table: "Orders", type: "text", nullable: true);

        migrationBuilder.CreateIndex(
            name: "IX_Orders_PosTransactionId",
            table: "Orders",
            column: "PosTransactionId",
            unique: true,
            filter: "\"PosTransactionId\" IS NOT NULL");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex(name: "IX_Orders_PosTransactionId", table: "Orders");
        migrationBuilder.DropColumn(name: "PosCustomerName", table: "Orders");
        migrationBuilder.DropColumn(name: "PosCustomerEmail", table: "Orders");
        migrationBuilder.DropColumn(name: "PosTransactionId", table: "Orders");
    }
}
