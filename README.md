# E-Commerce Application

Full-stack e-commerce app with ASP.NET Core Web API (clean architecture) + Angular + PostgreSQL.

## Structure

- `backend/` - ASP.NET Core Web API (.NET 10) clean architecture (Domain, Application, Infrastructure, API)
- `frontend/` - Angular 21 + Tailwind CSS

## Prerequisites

- .NET 10 SDK
- Node.js 22+
- PostgreSQL 18 (the development connection uses `postgres` / `1234`; update `appsettings.Development.json` for your local database)

## Backend

```bash
cd backend
dotnet restore
dotnet run --project src/ECommerce.API
```

Development startup applies pending EF Core migrations before seeding roles and the optional admin user. PostgreSQL must be running, the configured database must already exist, and the development connection string must match your local credentials. In production, apply migrations as a deployment step before starting the API.

API: http://localhost:5062 (Swagger is not enabled; use `/api/*`)
Development admin seed: `admin@ecommerce.com` / `Admin@1234` (Development only)

Store administrators can grant the `Employee` role from Studio → Customers, and choose there what each employee may do: orders, products, customer messages, point of sale, marketing, reports. New employees start with the first four. Settings, user management and records remain administrator-only. Role changes revoke the account's existing sessions; the employee must sign in again. Changes to what an employee may do apply at once, without signing in again.

Sessions: a person can be signed in on several devices. Each device has its own refresh token, stored hashed and usable once; tabs in one browser share it. Resetting the password, signing out everywhere, a role change or deactivation ends all of them, and open pages notice within about 20 seconds.

Point of sale: `/pos`. In production, open the register online once on each register device so its app shell and catalog are cached. The POS stores offline tickets in that browser's IndexedDB and syncs them when the API is available. Sync preserves the captured sale price; if recorded stock is short, it prevents negative inventory and writes the variance into the order for reconciliation. Card payments are recorded only after approval on a separate terminal; this app does not process or store card numbers. Store-wide preferences — store name, default language, currency, tax rate and label, delivery fees and free-delivery threshold, and POS/loyalty settings (Studio → Settings, administrator only) — are saved through `PUT /api/settings` and apply to the storefront, checkout, POS and order emails. Each device can override the store language from the footer language picker. Translated so far: menus, the home page, Studio navigation and settings, and the register. The product list, bag, checkout, account and help pages are in English only.

### Point of sale operations

- **Shifts:** a register must be opened with a counted float before it can sell. Each register name has one open shift at a time. Cash in/out is recorded with a reason, and closing compares counted cash with expected cash and prints a Z report. A shift can also be opened offline and is sent with the next sync.
- **Payments:** split between cash and an external card terminal. Card payments store only the amount and an optional approval code.
- **Refunds:** by line and quantity, with optional restocking, from Sales history. Refunds need an open shift and a connection. Employees can refund only when Studio → Settings allows it. POS orders are refunded from the register, not from Studio → Orders.
- **Discounts:** per line or per ticket. Employees are limited to the percentage in Studio → Settings; above that an administrator must sign in.
- **Loyalty:** members are found by phone or email, and can pay with points when a point value is set (0 turns this off).
- **Barcodes:** set on each product in Studio → Products. Any scanner that types the code and presses Enter works. `3*CODE` adds three.
- **Offline:** sales are kept on the device and synced once only, even if a request is repeated. A sale the server rejects appears as "review" with the reason and a Retry button. Don't clear browser data on a register that still shows sales to sync.

Shortcuts: `F2` search, `F4` hold, `F8` sales history, `F9` charge, `F10` shift.

### Product insights

Product pages show everyone how many people have the page open. Administrators also see visits, bag adds and orders on the product page and on the Studio dashboard (popular right now, most noticed, most added, most ordered).

- The homepage's "Popular right now" comes from the same data (last 30 days; an order counts for more than a bag add, a bag add for more than a visit). It appears once at least four products have activity; until then featured products are shown.
- An open page checks in every 25 seconds and stops counting when the shopper leaves, or after 90 seconds without a check-in. Two tabs in one browser count as one person; staff aren't counted.
- Returning within 30 minutes continues the same visit. Visits use a random browser ID that changes daily, so "visitors" over several days counts a returning person once per day.
- No account, name or IP address is stored with a visit. Visits and bag adds are deleted after 90 days.

### Online payment

Checkout offers cash on delivery, and online payment once a gateway is set up. SSLCommerz is built in (bKash, Nagad, cards, internet banking). Customers pay on its page, so card details never reach this store.

- **Development** uses `Payments:Provider=Test`: a pretend payment page where you choose paid, declined or cancelled. It can't be used in production.
- **Production** settings: `Payments__Provider=SslCommerz`, `Payments__ApiUrl` (public HTTPS address of this API), `Payments__SslCommerz__StoreId`, `Payments__SslCommerz__StorePassword`, and `Payments__SslCommerz__Live=true`. Leave `Live` out to use the SSLCommerz sandbox. Leave the provider empty to offer cash on delivery only. Keep the store password in a secret store.
- In the SSLCommerz panel, set the IPN address to `https://<your API>/api/payments/ipn`. For refunds, ask SSLCommerz to allow your server's IP address.
- An order counts as paid only after the API has asked the gateway itself and the reference, amount and currency match. If they don't, or the gateway calls the payment risky, it waits for an administrator in Studio → Orders.
- Unpaid orders hold their stock for 30 minutes, plus 15 for someone still on the payment page, and are then cancelled. Money that arrives later, or twice, is flagged for a refund.
- Administrators refund in Studio → Orders. Cancelling an order or completing a return does not send money by itself.
- Another gateway can be added by implementing `IPaymentGateway`.

### Product options

A product can have one or two options (such as size and colour) in Studio → Products. Each combination has its own stock, SKU and barcode, and can have its own cost, photo and extra price. Shoppers must choose before adding to the bag; the register asks, or scans the option's barcode.

### Stock

Studio → Stock shows what runs low, every change with its reason, purchase orders and suppliers.

- A product warns at its own level, or at the one in Settings.
- Receiving a purchase order adds the stock, in parts if needed, and can update what the product costs you.
- **Import:** Studio → Products → Import CSV matches lines by SKU and shows what will change first. Columns that are left out stay as they are. A file with a mistake is not imported at all.

### Delivery areas

Studio → Deliveries sets a price, a free-delivery amount and the days for areas, matched by city, then by state or region. Other addresses pay the price from Settings.

Orders can be handed to the courier Steadfast from Studio → Orders with `Courier__Provider=Steadfast` and `Courier__Steadfast__BaseUrl`, `__ApiKey`, `__SecretKey`. **This connection has not been tried against Steadfast's real service.** Check it with a test order first.

### Newsletters and bag reminders

- Studio → Newsletters writes, tests, schedules and sends to everyone who signed up. Every email has an unsubscribe link. `Email__NewsletterPerMinute` (60) keeps to your email provider's limit.
- Signed-in customers get one reminder about a bag they left, after the time set in Settings. They can turn it off in their account or from the email.

### Reports

Studio → Reports shows sales, profit, returning customers and coupon results. Profit needs what each product costs you, and counts from the moment that is entered: older sales have no cost.

### Staff security

- **Two-step sign-in** with an authenticator app is under Account → Sign-in & security. Settings can require it for all staff. An administrator can turn it off for someone who lost their phone.
- Studio → Records lists what staff changed, and errors from the API and from shoppers' browsers. Administrators get an email about new errors.

### Live updates and chat

Prices, stock, orders, reviews, notifications and chat update on open pages without a refresh. PostgreSQL triggers announce each change, so edits made directly in the database show up too, not only those made through the app.

- The browser connects to `/api/live` (SignalR). A reverse proxy must pass WebSocket upgrades on that path.
- The API listens for database changes on its own connection. If `DefaultConnection` goes through PgBouncer in transaction mode, set `ConnectionStrings__Live` to a direct PostgreSQL address.
- With several API servers, data and messages reach everyone. "Typing" and "online" are known only to the server a person is connected to.
- **Chat:** shoppers write from the chat button on any storefront page; staff answer in Studio → Messages. Guests leave an email so a reply can reach them, and their chat moves to their account when they sign in. If the shopper has left, the reply is emailed, which needs an email provider in production (see below).
- **Notifications:** signed-in customers see order progress and reminders under the bell. They are asked to review a delivered order, with one reminder later.
- **Often bought together:** the bag and product pages suggest products from past orders, and fill in with similar products until there are enough orders.

### Tests

Most API tests need a PostgreSQL server where they can create and drop their own temporary database:

```bash
cd backend
ECOMMERCE_TEST_DB="Host=localhost;Username=postgres;Password=..." dotnet test
```

The storefront tests cover the path from bag to order, permissions, options and the register:

```bash
cd frontend
npm test -- --watch=false
```

GitHub runs both on every push (`.github/workflows/checks.yml`), and then builds and starts the containers.

## Frontend

```bash
cd frontend
npm install
npm start
```

App: http://localhost:4200

Guest shopping bags are stored in a first-party `SameSite=Lax` cookie for up to 30 days. When a guest signs in, available items merge into the account's database cart; unavailable items are dropped and quantities are capped at current stock. Checkout works without an account: the order is reached through a private link in the confirmation email, and moves to the customer's account if they sign up with the same email address and confirm it.

Store pages are rendered on the server so search engines receive complete pages. In production the frontend is therefore a Node process, not a folder of static files:

```bash
npm ci && npm run build
SITE_URL=https://www.example.com API_URL=http://localhost:5062 PORT=4000 npm run serve:ssr
```

- `SITE_URL` (required): the public address shoppers use. Canonical links, `robots.txt` and link previews are built from it.
- `API_URL`: where the Node process reaches the API directly, without `/api`.
- Reverse proxy, all on one HTTPS origin: `/api/` and `/uploads/` go to the API, everything else goes to Node. Redirect other host names (such as the one without `www`) to `SITE_URL`.

### Deploy with containers

`compose.yaml` runs the whole store on one server: PostgreSQL, the API, the storefront and a proxy (Caddy) that gets the HTTPS certificate and compresses pages.

```bash
cp .env.example .env    # fill it in
docker compose up -d --build
```

Database changes are applied when the API starts, so make a backup before updating: `docker compose exec backup sh /backup.sh once`.

#### Backups

The `backup` service copies the database and the photos to `./backups` when it starts and then once a day, and keeps `BACKUP_KEEP_DAYS` days of database copies. `docker compose ps` shows it as unhealthy when the newest copy is more than a day old. Photos kept in a bucket aren't included.

- The copies are on the same server. Point `BACKUP_FOLDER` at another disk, or copy the folder elsewhere every day, so that losing the server doesn't lose them too. They hold customers' details: keep them private.
- To put a copy back, replacing everything in the database:

```bash
docker compose stop api web
docker compose run --rm restore database-20270101-020000.dump   # without a name it lists the copies
docker compose up -d
```

Try this once before you open, so you know it works.

To keep photos off the server, or to run more than one, set `Photos__Provider=S3` and the `Photos__S3__*` values in `.env.example`. Amazon S3, Cloudflare R2 and similar services work. Photos already uploaded are not moved.

### Settings of the API

Configure the API with environment variables or a secret store before deployment:

- `ConnectionStrings__DefaultConnection`
- `Jwt__Key` (at least 32 bytes), `Jwt__Issuer`, and `Jwt__Audience`
- `Cors__Origins__0` (and additional indexed entries when needed)
- `Authentication__FrontendOrigin`: the same address as `SITE_URL`; the sitemap and product feed use it
- `Proxy__Trusted__0`: address or range of your reverse proxy, such as `10.0.0.5` or `10.0.0.0/24`. Without it every visitor shares one rate limit
- `Database__MigrateOnStartup=true` only when you want the API to apply database changes itself
- `Admin__Email` and `Admin__Password` only when you want the API to create an initial administrator

- `Email__Provider=Smtp` with `Email__Smtp__Host` and `Email__Smtp__FromAddress` (required in production)
- Either the `Sms__Twilio__*` values, or `Sms__Provider=Disabled` together with `Authentication__PhoneLoginEnabled=false`

POS rollout order: back up the database, apply migrations (`dotnet ef migrations script --idempotent --project src/ECommerce.Infrastructure --startup-project src/ECommerce.API -o migrate.sql`, reviewed and run with `psql`), deploy the API, then the frontend. Set the tax, currency, cashier discount limit and refund permission in Studio → Settings, open `/pos` once on every register while online, and make one test sale, refund and shift close. HTTPS is required for offline start.

The API intentionally stops at startup when a production JWT signing key is missing or too short. Production settings do not contain a database password, JWT signing key, or default administrator password. Configure HTTPS, a production database, backups, and a same-origin API proxy in the hosting environment.

### Search engines and AI assistants

Each product, category and information page has its own title, description, canonical address and structured data. Categories live at `/category/<name>-<id>`. Old `/products?category=…` links and the old addresses of renamed products redirect permanently. Bag, checkout, account, Studio, POS and search-result pages stay out of search.

| Address | Purpose |
| --- | --- |
| `/robots.txt` | Tells crawlers what to skip and where the sitemap is |
| `/sitemap.xml` | Every active product, category and information page (refreshed every 10 minutes) |
| `/google-products.xml` | Product feed for Google Merchant Center |
| `/llms.txt` | The store in short for AI assistants: categories, delivery, returns, questions, contact details |
| `/products.md` | Every product with price, stock, options and description as plain text, for AI assistants |

After going live:

1. Add the site in [Google Search Console](https://search.google.com/search-console). Verify it by DNS, or put the HTML-tag code in `googleSiteVerification` in `site.config.ts`. Submit `sitemap.xml`.
2. In [Google Merchant Center](https://merchants.google.com), add `https://YOUR_SITE/google-products.xml` as a scheduled feed. Set up shipping, tax and returns there.
3. Check a product address with Google's [Rich Results Test](https://search.google.com/test/rich-results).
4. Enter your contact details in Studio → Settings, and write a unique description for every product and category. Enter manufacturers' barcodes: valid ones are sent to Google as GTINs.
5. Add the site in [Bing Webmaster Tools](https://www.bing.com/webmasters) and submit `sitemap.xml` there too. Bing's results also feed Copilot and other assistants.

`robots.txt` lets AI crawlers read the public pages. To keep one out, add a `User-agent` block for it in `frontend/src/server.ts`.

Ranking is Google's decision. It depends on content, competition, links from other sites and time.

### Google and Facebook sign-in

Create OAuth web applications in Google Cloud Console and Meta for Developers. Register these exact API callback URLs with the providers:

- Google: `https://YOUR_API_HOST/api/auth/external/google-callback` (local: `http://localhost:5062/api/auth/external/google-callback`)
- Facebook: `https://YOUR_API_HOST/api/auth/external/facebook-callback` (local: `http://localhost:5062/api/auth/external/facebook-callback`)

Configure the credentials as secrets/environment variables; never commit them:

- `Authentication__Google__ClientId` and `Authentication__Google__ClientSecret`
- `Authentication__Facebook__AppId` and `Authentication__Facebook__AppSecret`
- `Authentication__FrontendOrigin` must exactly match an origin in `Cors__Origins__0` (for local development, `http://localhost:4200`)

The login page only shows providers with complete credentials. Social login creates a customer account on first use. An email already registered with password login is not automatically linked; sign in with the existing method. Google email confirmation is accepted only when Google reports it verified. Facebook must return an email for first-time account creation.

### Email, password, and phone sign-in

- New email/password accounts must verify their email before password sign-in. Verification links expire after one hour and can be resent from the verification page.
- Password reset links expire after one hour. The API responds generically so callers can’t discover whether an email is registered.
- New passwords require at least 10 characters, uppercase and lowercase letters, a number, and a symbol. Five failed password attempts lock sign-in for 15 minutes.
- Phone sign-in is by one-time SMS code. A phone must be added with a country calling code, verified while signed in, and then it can be used to sign in. The selector includes worldwide calling codes and validates the number before submission.
- Auth-sensitive routes have per-IP rate limits; SMS code requests and code checks have tighter limits.

The app uses `IEmailSender` and `ISmsSender` interfaces so delivery vendors can be replaced by swapping their DI adapter. SMTP email and Twilio SMS adapters are included. Development uses console adapters that print verification links, reset links, and SMS codes to the API log; these are not suitable for production. Production requires a real email provider and Twilio SMS by default:

- `Email__Provider=Smtp`, `Email__Smtp__Host`, `Email__Smtp__Port`, `Email__Smtp__Username`, `Email__Smtp__Password`, `Email__Smtp__FromAddress`, `Email__Smtp__FromName`, `Email__Smtp__EnableSsl`
- `Sms__Provider=Twilio`, `Sms__Twilio__AccountSid`, `Sms__Twilio__AuthToken`, `Sms__Twilio__FromNumber`
- `Authentication__FrontendOrigin` and `Authentication__PhoneLoginEnabled=true`

Keep provider credentials in a secret store. The API fails at startup when a selected provider lacks required settings.

## Features

- Auth (JWT + refresh), roles (Admin/Employee/Customer)
- Products, Categories, Brands with search/filter/pagination
- Cart, Checkout, Orders with status tracking, online payment and refunds
- Reviews (verified purchase, moderation), product questions, Wishlist, back-in-stock alerts
- Live stock and prices, live chat with staff, customer notifications
- Order cancellation by the customer and order tracking for guests
- Addresses, Coupons
- Admin dashboard & CRUD management
- Employee store operations and an offline-capable point of sale with shifts, split payments, refunds, barcodes and loyalty
- Image upload
- Tailwind CSS UI
