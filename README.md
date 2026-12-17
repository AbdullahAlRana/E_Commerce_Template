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

## Frontend

```bash
cd frontend
npm install
npm start
```

App: http://localhost:4200

Guest shopping bags are stored in a first-party `SameSite=Lax` cookie for up to 30 days. When a guest signs in, available items merge into the account's database cart; unavailable items are dropped and quantities are capped at current stock. Checkout still requires sign-in.

Production builds use `/api`, so serve the API behind the same origin (for example, with a reverse proxy). Configure the API with environment variables or a secret store before deployment:

- `ConnectionStrings__DefaultConnection`
- `Jwt__Key` (at least 32 bytes), `Jwt__Issuer`, and `Jwt__Audience`
- `Cors__Origins__0` (and additional indexed entries when needed)
- `Admin__Email` and `Admin__Password` only when you want the API to create an initial administrator

The API intentionally stops at startup when a production JWT signing key is missing or too short. Production settings do not contain a database password, JWT signing key, or default administrator password. Configure HTTPS, a production database, backups, and a same-origin API proxy in the hosting environment.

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
- Employee store operations and an offline-capable point-of-sale register
- Image upload
- Tailwind CSS UI
