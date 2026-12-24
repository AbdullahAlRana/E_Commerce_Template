using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ECommerce.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddChatNotificationsAndLiveUpdates : Migration
    {
        private static readonly string[] LiveTables =
        [
            "Products", "Categories", "Brands", "StoreSettings", "Orders", "ReturnRequests", "Coupons", "DeliveryPartners",
            "Reviews", "ProductQuestions", "StockAlerts", "ChatConversations", "ChatMessages", "UserNotifications"
        ];

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ChatConversations",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<string>(type: "character varying(450)", maxLength: 450, nullable: true),
                    GuestKeyHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    CustomerName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    CustomerEmail = table.Column<string>(type: "character varying(256)", maxLength: 256, nullable: true),
                    IsClosed = table.Column<bool>(type: "boolean", nullable: false),
                    AssignedToUserId = table.Column<string>(type: "character varying(450)", maxLength: 450, nullable: true),
                    AssignedToName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    LastMessageAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    LastMessagePreview = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    LastMessageFromStaff = table.Column<bool>(type: "boolean", nullable: false),
                    UnreadByStaff = table.Column<int>(type: "integer", nullable: false),
                    UnreadByCustomer = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    IsDeleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ChatConversations", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "UserNotifications",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<string>(type: "character varying(450)", maxLength: 450, nullable: false),
                    Key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Kind = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    Body = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    Link = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    ReadAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    IsDeleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UserNotifications", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "ChatMessages",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ConversationId = table.Column<Guid>(type: "uuid", nullable: false),
                    ClientId = table.Column<Guid>(type: "uuid", nullable: false),
                    FromStaff = table.Column<bool>(type: "boolean", nullable: false),
                    SenderUserId = table.Column<string>(type: "character varying(450)", maxLength: 450, nullable: true),
                    SenderName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    Text = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false),
                    TopicKind = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: true),
                    TopicLabel = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    TopicRef = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    IsDeleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ChatMessages", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ChatMessages_ChatConversations_ConversationId",
                        column: x => x.ConversationId,
                        principalTable: "ChatConversations",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ChatConversations_GuestKeyHash",
                table: "ChatConversations",
                column: "GuestKeyHash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ChatConversations_IsClosed_LastMessageAt",
                table: "ChatConversations",
                columns: new[] { "IsClosed", "LastMessageAt" });

            migrationBuilder.CreateIndex(
                name: "IX_ChatConversations_UserId",
                table: "ChatConversations",
                column: "UserId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ChatMessages_ConversationId_ClientId",
                table: "ChatMessages",
                columns: new[] { "ConversationId", "ClientId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ChatMessages_ConversationId_CreatedAt",
                table: "ChatMessages",
                columns: new[] { "ConversationId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_UserNotifications_UserId_CreatedAt",
                table: "UserNotifications",
                columns: new[] { "UserId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_UserNotifications_UserId_Key",
                table: "UserNotifications",
                columns: new[] { "UserId", "Key" },
                unique: true);

            // Every committed change to these tables is announced on "store_changes". The API passes it on to open pages.
            migrationBuilder.Sql("""
                CREATE FUNCTION notify_store_change() RETURNS trigger LANGUAGE plpgsql AS $$
                DECLARE
                    r jsonb;
                    status_changed boolean := null;
                BEGIN
                    IF TG_OP = 'DELETE' THEN r := to_jsonb(OLD); ELSE r := to_jsonb(NEW); END IF;
                    IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'Orders' THEN status_changed := (to_jsonb(OLD)->'Status') IS DISTINCT FROM (r->'Status'); END IF;
                    PERFORM pg_notify('store_changes', jsonb_strip_nulls(jsonb_build_object(
                        't', TG_TABLE_NAME, 'op', TG_OP, 'id', r->>'Id', 'u', r->>'UserId', 'o', r->>'OrderId', 'p', r->>'ProductId', 's', status_changed))::text);
                    RETURN NULL;
                END $$;
                """);
            foreach (var table in LiveTables)
            {
                migrationBuilder.Sql($"""CREATE TRIGGER store_change AFTER INSERT OR DELETE ON "{table}" FOR EACH ROW EXECUTE FUNCTION notify_store_change();""");
                migrationBuilder.Sql($"""CREATE TRIGGER store_change_update AFTER UPDATE ON "{table}" FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION notify_store_change();""");
            }
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            foreach (var table in LiveTables)
            {
                migrationBuilder.Sql($"""DROP TRIGGER store_change ON "{table}";""");
                migrationBuilder.Sql($"""DROP TRIGGER store_change_update ON "{table}";""");
            }
            migrationBuilder.Sql("DROP FUNCTION notify_store_change();");

            migrationBuilder.DropTable(
                name: "ChatMessages");

            migrationBuilder.DropTable(
                name: "UserNotifications");

            migrationBuilder.DropTable(
                name: "ChatConversations");
        }
    }
}
