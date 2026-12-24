FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
# Project files first, so packages are only fetched again when they change.
COPY src/ECommerce.Domain/*.csproj src/ECommerce.Domain/
COPY src/ECommerce.Application/*.csproj src/ECommerce.Application/
COPY src/ECommerce.Infrastructure/*.csproj src/ECommerce.Infrastructure/
COPY src/ECommerce.API/*.csproj src/ECommerce.API/
RUN dotnet restore src/ECommerce.API/ECommerce.API.csproj
COPY src/ src/
RUN dotnet publish src/ECommerce.API/ECommerce.API.csproj -c Release -o /app --no-restore /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
# Photos live here unless they are kept in a bucket. The API doesn't run as root, so it must own the folder.
RUN mkdir -p wwwroot/uploads && chown -R $APP_UID wwwroot/uploads
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "ECommerce.API.dll"]
