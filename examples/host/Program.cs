// The smallest host that can serve a co-op game: static files and a relay.
// This is the entire server-side integration, and it is the same eight lines
// whatever the game is — the relay never looks inside a frame.

using CCLLC.Coop;

var app = WebApplication.CreateBuilder(args).Build();

app.UseWebSockets();

// The relay says nothing until you give it somewhere to say it. A delegate
// rather than an ILogger so the package carries no dependency beyond the
// framework reference -- this line is the bridge, and it is the whole cost.
Relay.Log = (evt, data) => Console.WriteLine(data is null ? $"relay: {evt}" : $"relay: {evt} {data}");

// How long a dropped player's seat is held, for a host that wants something
// other than the relay's thirty seconds: `--Relay:ResumeWindowMs=3000` on the
// command line, or `Relay__ResumeWindowMs` in the environment. Zero makes any
// drop final. The relay's own test run asks for a short one, so that it can
// watch a window shut without sleeping through half a minute.
if (app.Configuration.GetValue<int?>("Relay:ResumeWindowMs") is { } resumeMs)
{
    Relay.ResumeWindow = TimeSpan.FromMilliseconds(resumeMs);
}

// Counters, for a dashboard or a smoke test. Open sockets, listed lobbies,
// active pairs, and totals since the process started.
app.MapGet("/health/relay", () => Relay.Stats());

app.Map("/ws/mp", async ctx =>
{
    if (!ctx.WebSockets.IsWebSocketRequest) { ctx.Response.StatusCode = 400; return; }
    using var socket = await ctx.WebSockets.AcceptWebSocketAsync();
    await Relay.Run(socket);
});

// A trailing slash is not cosmetic under a virtual directory; see
// docs/TROUBLESHOOTING.md. Harmless at a site root, so it is always here.
app.Use(async (ctx, next) =>
{
    if (ctx.Request.Path == "" && ctx.Request.PathBase.HasValue)
    {
        ctx.Response.Redirect($"{ctx.Request.PathBase}/{ctx.Request.QueryString}", permanent: false);
        return;
    }
    await next();
});

app.UseDefaultFiles();
app.UseStaticFiles();
// Routing after the static files, not first, where WebApplication puts it
// unless told. First, it picks the fallback below for a folder address like
// /editor/ before UseDefaultFiles can make it /editor/index.html, and every
// page of a game but the home page answers with the home page.
app.UseRouting();
app.MapFallbackToFile("index.html");

Console.WriteLine("air hockey sample: http://localhost:5123  (open two windows)");
app.Run();
