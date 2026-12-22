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

Store administrators can grant the `Employee` role from Studio → Customers. Employees can manage products, stock, categories, brands, fulfilment orders, and the point of sale. The finance dashboard, coupons, and user management remain administrator-only. Role changes revoke the account's existing sessions; the employee must sign in again.

Point of sale: `/pos`. In production, open the register online once on each register device so its app shell and catalog are cached. The POS stores offline tickets in that browser's IndexedDB and syncs them when the API is available. Sync preserves the captured sale price; if recorded stock is short, it prevents negative inventory and writes the variance into the order for reconciliation. Card payments are recorded only after approval on a separate terminal; this app does not process or store card numbers. Store-wide preferences — store name, default language, currency, tax rate and label, delivery fees and free-delivery threshold, and POS/loyalty settings (Studio → Settings, administrator only) — are saved through `PUT /api/settings` and apply to the storefront, checkout, POS and order emails. Each device can override the store language from the footer language picker.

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

### Tests

The POS and product insight tests need a PostgreSQL server where they can create and drop their own temporary database:

```bash
cd backend
ECOMMERCE_TEST_DB="Host=localhost;Username=postgres;Password=..." dotnet test
```

## Frontend

```bash
cd frontend
npm install
npm start
```

App: http://localhost:4200

Guest shopping bags are stored in a first-party `SameSite=Lax` cookie for up to 30 days. When a guest signs in, available items merge into the account's database cart; unavailable items are dropped and quantities are capped at current stock. Checkout still requires sign-in.

Store pages are rendered on the server so search engines receive complete pages. In production the frontend is therefore a Node process, not a folder of static files:

```bash
npm ci && npm run build
SITE_URL=https://www.example.com API_URL=http://localhost:5062 PORT=4000 npm run serve:ssr
```

- `SITE_URL` (required): the public address shoppers use. Canonical links, `robots.txt` and link previews are built from it.
- `API_URL`: where the Node process reaches the API directly, without `/api`.
- Reverse proxy, all on one HTTPS origin: `/api/` and `/uploads/` go to the API, everything else goes to Node. Redirect other host names (such as the one without `www`) to `SITE_URL`.

Configure the API with environment variables or a secret store before deployment:

- `ConnectionStrings__DefaultConnection`
- `Jwt__Key` (at least 32 bytes), `Jwt__Issuer`, and `Jwt__Audience`
- `Cors__Origins__0` (and additional indexed entries when needed)
- `Authentication__FrontendOrigin`: the same address as `SITE_URL`; the sitemap and product feed use it
- `Admin__Email` and `Admin__Password` only when you want the API to create an initial administrator

- `Email__Provider=Smtp` with `Email__Smtp__Host` and `Email__Smtp__FromAddress` (required in production)
- Either the `Sms__Twilio__*` values, or `Sms__Provider=Disabled` together with `Authentication__PhoneLoginEnabled=false`

POS rollout order: back up the database, apply migrations (`dotnet ef migrations script --idempotent --project src/ECommerce.Infrastructure --startup-project src/ECommerce.API -o migrate.sql`, reviewed and run with `psql`), deploy the API, then the frontend. Set the tax, currency, cashier discount limit and refund permission in Studio → Settings, open `/pos` once on every register while online, and make one test sale, refund and shift close. HTTPS is required for offline start.

The API intentionally stops at startup when a production JWT signing key is missing or too short. Production settings do not contain a database password, JWT signing key, or default administrator password. Configure HTTPS, a production database, backups, and a same-origin API proxy in the hosting environment.

### Search engines

Each product, category and information page has its own title, description, canonical address and structured data. Categories live at `/category/<name>-<id>`. Old `/products?category=…` links and the old addresses of renamed products redirect permanently. Bag, checkout, account, Studio, POS and search-result pages stay out of search.

| Address | Purpose |
| --- | --- |
| `/robots.txt` | Tells crawlers what to skip and where the sitemap is |
| `/sitemap.xml` | Every active product, category and information page (refreshed every 10 minutes) |
| `/google-products.xml` | Product feed for Google Merchant Center |

After going live:

1. Add the site in [Google Search Console](https://search.google.com/search-console). Verify it by DNS, or put the HTML-tag code in `googleSiteVerification` in `site.config.ts`. Submit `sitemap.xml`.
2. In [Google Merchant Center](https://merchants.google.com), add `https://YOUR_SITE/google-products.xml` as a scheduled feed. Set up shipping, tax and returns there.
3. Check a product address with Google's [Rich Results Test](https://search.google.com/test/rich-results).
4. Replace the placeholder contact details in `site.config.ts`, and write a unique description for every product and category. Enter manufacturers' barcodes: valid ones are sent to Google as GTINs.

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
- Cart, Checkout, Orders with status tracking
- Reviews, Ratings, Wishlist
- Addresses, Coupons
- Admin dashboard & CRUD management
- Employee store operations and an offline-capable point of sale with shifts, split payments, refunds, barcodes and loyalty
- Image upload
- Tailwind CSS UI
