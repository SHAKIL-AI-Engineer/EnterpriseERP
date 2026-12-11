using Serilog;
using Yarp.ReverseProxy.Configuration;
using Yarp.ReverseProxy.Forwarder;

var builder = WebApplication.CreateBuilder(args);

builder.Host.UseSerilog((ctx, cfg) =>
{
    cfg.ReadFrom.Configuration(ctx.Configuration);
    cfg.Enrich.FromLogContext();
    cfg.WriteTo.Console();
});

var frontendUrl = (builder.Configuration["Edge:FrontendUrl"] ?? "http://127.0.0.1:3000").TrimEnd('/');
var apiUrl = (builder.Configuration["Edge:ApiUrl"] ?? "http://127.0.0.1:5000").TrimEnd('/');
var redirectToHttps = builder.Configuration.GetValue("Edge:RedirectToHttps", false);
var httpsPort = builder.Configuration.GetValue("Edge:HttpsPort", 8443);

// Single public listener:
//   /api/*, /uploads/* -> Platform.Host (Kestrel, loopback only)
//   everything else    -> Next.js standalone server (loopback only)
builder.Services
    .AddReverseProxy()
    .LoadFromMemory(
        routes:
        [
            new RouteConfig
            {
                RouteId = "api",
                ClusterId = "api",
                Order = 10,
                Match = new RouteMatch { Path = "/api/{**catch-all}" },
            },
            new RouteConfig
            {
                RouteId = "uploads",
                ClusterId = "api",
                Order = 10,
                Match = new RouteMatch { Path = "/uploads/{**catch-all}" },
            },
            new RouteConfig
            {
                RouteId = "web",
                ClusterId = "web",
                Order = 1000,
                Match = new RouteMatch { Path = "/{**catch-all}" },
            },
        ],
        clusters:
        [
            new ClusterConfig
            {
                ClusterId = "api",
                Destinations = new Dictionary<string, DestinationConfig>
                {
                    ["primary"] = new() { Address = $"{apiUrl}/" },
                },
                HttpRequest = new ForwarderRequestConfig
                {
                    // Excel imports/exports and long-running report generation.
                    ActivityTimeout = TimeSpan.FromMinutes(30),
                },
            },
            new ClusterConfig
            {
                ClusterId = "web",
                Destinations = new Dictionary<string, DestinationConfig>
                {
                    ["primary"] = new() { Address = $"{frontendUrl}/" },
                },
                HttpRequest = new ForwarderRequestConfig
                {
                    ActivityTimeout = TimeSpan.FromMinutes(5),
                },
            },
        ]);

builder.Services.AddHealthChecks();

var app = builder.Build();

app.UseSerilogRequestLogging();

if (redirectToHttps)
{
    app.UseHsts();
    app.Use(async (context, next) =>
    {
        if (!context.Request.IsHttps && !context.Request.Path.StartsWithSegments("/edge-health"))
        {
            var host = context.Request.Host.Host;
            var portSuffix = httpsPort == 443 ? string.Empty : $":{httpsPort}";
            var target = $"https://{host}{portSuffix}{context.Request.Path}{context.Request.QueryString}";
            context.Response.Redirect(target, permanent: false);
            return;
        }

        await next(context);
    });
}

app.MapHealthChecks("/edge-health").AllowAnonymous();
app.MapReverseProxy();

await app.RunAsync();
