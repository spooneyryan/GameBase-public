using System.Text.Json;
using System.Text.Json.Nodes;

namespace CCLLC.Coop;

// The SERVER HALF of the co-op component. Its client half is packages/coop,
// and the two are one thing in two languages: the wire format is a contract
// between them, which is why they live in one repository and ship on one
// version number. See PROTOCOL_VERSION below and in coop.ts — CI fails if
// they disagree.
//
// It holds no game state and steps no simulation. It pairs two deterministic
// clients and forwards their opaque input frames, and that is the whole
// reason one relay serves any game built on this: a lane shooter and an air
// hockey table produce different frames and it never looks inside them.
//
// PROTOCOL 2 is about making one relay actually serve every game rather than
// merely being able to in principle. `list` is scoped to the caller's own
// pairing token, a lobby can be private behind a four-letter code, a host can
// take its own lobby down, and the process will now tell you what it is doing.

/// <summary>
/// The co-op lobby and relay. Holds no game state and steps no sim: it pairs
/// two deterministic clients and forwards their input frames. One receive loop
/// per socket; shared dictionaries under a lock.
/// </summary>
public static class Relay
{
    /// <summary>
    /// Bumped when the wire format changes in a way older clients cannot read.
    /// MUST match PROTOCOL_VERSION in the client half; scripts/check-protocol
    /// fails the build if it does not.
    ///
    /// Enforced on `host`, `join`, `spectate` and `resume`: a client whose `v`
    /// differs from this is answered `mismatch` rather than served. For a long time this constant
    /// existed and was never read, which meant bumping it did nothing at all
    /// and the build-time check guarding it was theatre.
    ///
    /// 1 → 2: `list` now takes the caller's pairing token and answers only
    /// lobbies matching it, `host` accepts `private` and mints a join code,
    /// `join` accepts `code` instead of `id`, and `cancel` exists. A version-1
    /// client talking to a version-2 relay would list every game on the box and
    /// believe a private lobby was public, which is why this is a refusal
    /// rather than a graceful degradation.
    ///
    /// NOT bumped for `bye`, the goodbye a client sends as it leaves on
    /// purpose, because nothing on either side misreads it. A relay from
    /// before it drops it unread and holds the seat as it always did; a
    /// client from before it never sends one, and its close is treated as the
    /// drop it always was. Every mixed pair gets the behaviour it had, so a
    /// bump would only refuse pairs that work.
    /// </summary>
    public const int ProtocolVersion = 2;

    /// <summary>
    /// A message may not assemble to more than this. `host` carries a whole
    /// level payload so the cap cannot be mean, but without one a client can
    /// stream continuation frames forever and the server grows a buffer until
    /// it dies -- on an endpoint that is typically anonymous.
    /// </summary>
    private const int MaxMessageBytes = 1024 * 1024;

    /// <summary>
    /// How long a lobby nobody joins stays listed.
    ///
    /// There was no expiry at all, so every abandoned tab left an entry behind
    /// for the life of the process. On one machine that is untidy; on a shared
    /// relay it is a lobby list nobody can find anything in, and eventually a
    /// dictionary nobody can iterate cheaply. Twenty minutes is far longer than
    /// anyone waits for a friend and far shorter than an afternoon.
    /// </summary>
    public static TimeSpan LobbyLifetime { get; set; } = TimeSpan.FromMinutes(20);

    /// <summary>
    /// Most messages one socket may send per second before it is disconnected.
    ///
    /// A game at 60fps sends about 60 input frames a second plus the odd ping,
    /// and a client catching up after a stall sends a burst. 400 leaves an
    /// order of magnitude of headroom and still stops a loop hammering an
    /// anonymous endpoint. Set to zero to disable.
    /// </summary>
    public static int MaxMessagesPerSecond { get; set; } = 400;

    /// <summary>
    /// How long a dropped player has to come back before the match is over.
    ///
    /// Any transport blip used to end the match outright: the relay tore the
    /// pairing down in its `finally` and the surviving player got `peer-gone`.
    /// The consumers here are browsers and, by our own documentation, phones —
    /// a cellular radio waking from idle is already the reason the round-trip
    /// sampler exists. Thirty seconds is long enough for a tunnel and a lift,
    /// and short enough that nobody stares at "reconnecting" wondering.
    ///
    /// Set to zero to restore the old behaviour: a drop is immediately final.
    /// The relay holds no game state while it waits — only a token and two
    /// socket handles, one of which is already dead.
    /// </summary>
    public static TimeSpan ResumeWindow { get; set; } = TimeSpan.FromSeconds(30);

    /// <summary>
    /// Where the relay says what it is doing. Does nothing until you set it.
    ///
    /// A delegate rather than an ILogger, deliberately: this package carries no
    /// dependency beyond the framework reference, and a host that wants real
    /// logging writes one line to bridge it. What matters is that there IS a
    /// seam -- the relay previously had no logging of any kind, three bare
    /// `catch {}` blocks, and no way to answer "is anyone playing?" except by
    /// attaching a debugger.
    ///
    /// <code>
    /// Relay.Log = (evt, data) => logger.LogInformation("relay {Event} {Data}", evt, data);
    /// </code>
    /// </summary>
    public static Action<string, string?>? Log { get; set; }

    private static void Say(string evt, string? data = null)
    {
        try { Log?.Invoke(evt, data); }
        catch { /* a broken log sink must never take the relay down with it */ }
    }

    /// <summary>
    /// Counters, for a health endpoint or a dashboard. Cheap to read.
    /// </summary>
    public readonly record struct RelayStats(
        int OpenSockets,
        int ListedLobbies,
        int ActivePairs,
        long TotalConnections,
        long TotalMatches,
        long FramesForwarded,
        long MessagesRejected,
        int Watchers);

    private static long _totalConnections;
    private static long _totalMatches;
    private static long _framesForwarded;
    private static long _messagesRejected;
    private static int _openSockets;

    /// <summary>
    /// A snapshot of what the relay is doing. Wire this to a health endpoint:
    /// <code>app.MapGet("/health/relay", () => Relay.Stats());</code>
    /// </summary>
    public static RelayStats Stats()
    {
        lock (Gate)
        {
            return new RelayStats(
                _openSockets,
                Lobbies.Count,
                Peers.Count / 2,
                _totalConnections,
                _totalMatches,
                _framesForwarded,
                _messagesRejected,
                Watching.Count);
        }
    }

    private sealed class Lobby
    {
        public string Id = "";
        public string Name = "";
        public string LevelName = "";
        public JsonNode? Level;
        public long Seed;
        public string Mp = "";
        public string? Code;
        public DateTimeOffset OpenedAt;
        public System.Net.WebSockets.WebSocket Host = null!;
    }

    private static readonly object Gate = new();
    private static int _seq = 1;
    private static readonly Dictionary<string, Lobby> Lobbies = new();
    private static readonly Dictionary<string, Lobby> ByCode = new(StringComparer.OrdinalIgnoreCase);
    private static readonly Dictionary<System.Net.WebSockets.WebSocket, Lobby> Hosting = new();
    private static readonly Dictionary<System.Net.WebSockets.WebSocket, System.Net.WebSockets.WebSocket> Peers = new();

    /// <summary>
    /// A seat somebody may still come back to.
    ///
    /// This is the entire state a resume needs, and it is worth noticing what
    /// is NOT in it: no game state, no inputs, no tick. The relay still knows
    /// nothing about the simulation. It holds a token and the socket of the
    /// player still waiting, and the two clients do the rest between
    /// themselves — which is the same reason a resync is a message the peer
    /// answers rather than a buffer the server keeps.
    /// </summary>
    private sealed class Vacancy
    {
        public string Token = "";
        public string Mp = "";
        public System.Net.WebSockets.WebSocket Waiting = null!;
        public DateTimeOffset DroppedAt;
        public bool Closed;
        /// <summary>
        /// The match this seat belongs to, so that it can end when the seat
        /// does. Declared below; still nothing here is game state.
        /// </summary>
        public Match? Match;
    }

    private static readonly Dictionary<string, Vacancy> Vacancies = new();

    /// <summary>
    /// Is this socket in a match already: paired, waiting on a seat held for
    /// it, or watching? Call it under <see cref="Gate"/>.
    ///
    /// One question, because it was three asked in different places and each
    /// place forgot one. Every way into a game once asked only about Peers.
    ///
    /// WAITING was the first one missing. A player whose partner dropped has
    /// no entry in Peers -- the pair came apart with the socket -- so that
    /// player could host, join, watch or take another seat while one was
    /// still held for them. The dropped player's resume then overwrote
    /// whatever pairing that made, and the third player was left with nobody
    /// on the other end and no <c>peer-gone</c>.
    ///
    /// WATCHING was the second. Only a second <c>spectate</c> asked about it,
    /// so a watcher could host, join or take a seat, and was then sent two
    /// matches down one connection. Watching is declared below.
    ///
    /// Every vacancy in the table is open: one that is resumed, abandoned or
    /// expired is removed as it closes. A seat whose window has shut but
    /// whose expiry has not yet run still counts, deliberately. The player
    /// waiting on it is about to be sent <c>peer-gone</c>, and letting them
    /// open a lobby in that sliver would deliver it to a socket that had
    /// moved on.
    /// </summary>
    private static bool Busy(System.Net.WebSockets.WebSocket ws)
    {
        if (Peers.ContainsKey(ws) || Watching.ContainsKey(ws)) return true;
        foreach (var held in Vacancies.Values)
        {
            if (ReferenceEquals(held.Waiting, ws)) return true;
        }
        return false;
    }

    /// <summary>
    /// A match in progress, so that somebody can watch it.
    ///
    /// Spectating is nearly free in an inputs-only architecture and impossible
    /// in most others: a spectator is a third socket that receives both input
    /// streams and sends none, and the simulation it runs is the same one the
    /// players run. The relay still holds no game state -- it forwards the same
    /// opaque frames to one more listener, tagged with which seat sent them,
    /// because a watcher has no other way to tell.
    /// </summary>
    private sealed class Match
    {
        public string Id = "";
        public string Mp = "";
        public JsonNode? Level;
        public long Seed;
        /// <summary>
        /// The sockets in seats 0 and 1 NOW, which after a resume are not the
        /// two the match started on. A watcher's copy of a frame is tagged by
        /// which of these sent it.
        /// </summary>
        public System.Net.WebSockets.WebSocket A = null!;
        public System.Net.WebSockets.WebSocket B = null!;
        public readonly List<System.Net.WebSockets.WebSocket> Watchers = new();
    }

    private static readonly Dictionary<string, Match> Matches = new();
    private static readonly Dictionary<System.Net.WebSockets.WebSocket, Match> InMatch = new();
    private static readonly Dictionary<System.Net.WebSockets.WebSocket, Match> Watching = new();
    /// <summary>The seat a live socket could vacate, for its own token.</summary>
    private static readonly Dictionary<System.Net.WebSockets.WebSocket, string> ResumeTokens = new();

    private static string MintResumeToken()
    {
        // Guessable is the failure here, not collidable: a token IS the right
        // to take over a seat mid-match. 128 bits from the crypto generator,
        // where lobby codes get four friendly characters from a shared
        // alphabet, because a lobby code is read aloud and this never is.
        Span<byte> bytes = stackalloc byte[16];
        System.Security.Cryptography.RandomNumberGenerator.Fill(bytes);
        return Convert.ToHexString(bytes);
    }

    /// <summary>
    /// One send at a time per socket.
    ///
    /// .NET forbids concurrent SendAsync on a single WebSocket — it throws
    /// rather than queueing, unlike the `ws` package the TypeScript relay is
    /// built on. And every socket here is written to by TWO tasks: its own
    /// receive loop (pong, hosted, lobbies, start) and its peer's (every
    /// forwarded input frame). Overlap those and the send throws, the catch
    /// below swallows it, and a frame vanishes — which in lockstep is not a
    /// dropped frame but a permanent stall, both players waiting forever on
    /// a tick that will never arrive. Keyed weakly, so a closed socket's
    /// gate is collected with it.
    /// </summary>
    private static readonly System.Runtime.CompilerServices.ConditionalWeakTable<
        System.Net.WebSockets.WebSocket, SemaphoreSlim> SendGates = new();

    private static async Task Send(System.Net.WebSockets.WebSocket ws, JsonNode msg)
    {
        var gate = SendGates.GetValue(ws, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync();
        try
        {
            var bytes = System.Text.Encoding.UTF8.GetBytes(msg.ToJsonString());
            await ws.SendAsync(bytes, System.Net.WebSockets.WebSocketMessageType.Text, true, CancellationToken.None);
        }
        catch (Exception error)
        {
            // Still swallowed -- a dead socket's cleanup happens in its own
            // loop, and throwing here would take down the PEER's receive loop
            // rather than the dead one's. What is new is that it is no longer
            // silent: a send failing is how a frame vanishes, and in lockstep a
            // vanished frame is a permanent stall rather than a dropped packet.
            Say("send-failed", error.GetType().Name);
        }
        finally { gate.Release(); }
    }

    /// <summary>
    /// Drop lobbies nobody joined. Called on every list and every host, which
    /// is often enough on a busy relay and harmless on an idle one -- there is
    /// deliberately no timer, because a background timer in a library is a
    /// thing a host cannot see, cannot stop, and did not ask for.
    /// </summary>
    private static void ReapExpired()
    {
        if (LobbyLifetime <= TimeSpan.Zero) return;
        var cutoff = DateTimeOffset.UtcNow - LobbyLifetime;
        List<Lobby>? dead = null;
        foreach (var lobby in Lobbies.Values)
        {
            if (lobby.OpenedAt < cutoff) (dead ??= new()).Add(lobby);
        }
        if (dead is null) return;
        foreach (var lobby in dead)
        {
            Lobbies.Remove(lobby.Id);
            Hosting.Remove(lobby.Host);
            if (lobby.Code is not null) ByCode.Remove(lobby.Code);
        }
        Say("lobbies-reaped", dead.Count.ToString());
    }

    // Ambiguity removed rather than trusted to luck: no vowels (so no code is
    // ever a word, in any language, in front of anybody), and no O/0 or I/1,
    // which are the pairs people actually mistype when reading a code aloud.
    private const string CodeAlphabet = "BCDFGHJKLMNPQRSTVWXYZ23456789";

    private static string MintCode()
    {
        Span<char> code = stackalloc char[4];
        for (var attempt = 0; attempt < 64; attempt++)
        {
            for (var i = 0; i < code.Length; i++)
            {
                code[i] = CodeAlphabet[Random.Shared.Next(CodeAlphabet.Length)];
            }
            var candidate = new string(code);
            if (!ByCode.ContainsKey(candidate)) return candidate;
        }
        // 29^4 is 707,281 and a relay holding enough lobbies to exhaust 64
        // tries has a much larger problem. Falling back to the sequence keeps
        // the invariant that a code is unique, which is the part that matters.
        return $"X{_seq:D3}";
    }

    /// <summary>
    /// Serves one accepted WebSocket until it closes. This is the whole
    /// integration: accept the socket in your endpoint, hand it here, and the
    /// relay owns it from that point — lobby handshake, pairing, and
    /// forwarding — for as long as the connection lives.
    /// </summary>
    /// <param name="ws">
    /// An already-accepted socket. Ownership passes to the relay; do not read
    /// from or write to it elsewhere, since a concurrent send on one socket
    /// throws rather than queueing.
    /// </param>
    /// <returns>
    /// A task that completes when the socket closes or faults. Any lobby this
    /// socket was hosting, and any pairing it was part of, is torn down first.
    /// </returns>
    public static async Task Run(System.Net.WebSockets.WebSocket ws)
    {
        var buffer = new byte[64 * 1024];
        lock (Gate) { _openSockets++; _totalConnections++; }
        Say("socket-open");

        // Rate limiting, as a sliding second. Two fields rather than a queue of
        // timestamps: a relay carrying a thousand sockets should not also carry
        // a thousand growing lists to police them.
        var windowStart = DateTimeOffset.UtcNow;
        var inWindow = 0;

        try
        {
            while (ws.State == System.Net.WebSockets.WebSocketState.Open)
            {
                using var ms = new MemoryStream();
                System.Net.WebSockets.WebSocketReceiveResult result;
                var oversized = false;
                do
                {
                    result = await ws.ReceiveAsync(buffer, CancellationToken.None);
                    if (result.MessageType == System.Net.WebSockets.WebSocketMessageType.Close) return;
                    if (ms.Length + result.Count > MaxMessageBytes) { oversized = true; break; }
                    ms.Write(buffer, 0, result.Count);
                } while (!result.EndOfMessage);

                // Drop the connection rather than the message. A client that
                // sent something this large is either broken or hostile, and
                // draining the rest of it is doing its work for it.
                if (oversized)
                {
                    lock (Gate) _messagesRejected++;
                    Say("oversized-message");
                    return;
                }

                if (MaxMessagesPerSecond > 0)
                {
                    var now = DateTimeOffset.UtcNow;
                    if (now - windowStart >= TimeSpan.FromSeconds(1)) { windowStart = now; inWindow = 0; }
                    if (++inWindow > MaxMessagesPerSecond)
                    {
                        lock (Gate) _messagesRejected++;
                        Say("rate-limited");
                        return;
                    }
                }

                JsonNode? msg;
                try { msg = JsonNode.Parse(System.Text.Encoding.UTF8.GetString(ms.ToArray())); }
                catch { continue; }
                if (msg is null) continue;

                var t = Str(msg, "t");
                if (t == "host")
                {
                    if ((int)Num(msg, "v") != ProtocolVersion)
                    {
                        await Send(ws, new JsonObject { ["t"] = "mismatch" });
                        continue;
                    }
                    var name = Str(msg, "name") ?? "someone";
                    Lobby? lobby = null;
                    var busy = false;
                    lock (Gate)
                    {
                        ReapExpired();
                        // A client already in a game must not also open a lobby:
                        // it leaves an entry in Peers that nothing later cleans
                        // up. Tested INSIDE the lock that does the writing --
                        // checking first and mutating after leaves a window in
                        // which someone joins this socket's own lobby in
                        // between, which is the one moment it matters.
                        if (Busy(ws)) busy = true;
                        else
                        {
                            if (Hosting.TryGetValue(ws, out var old)) Remove(old);
                            lobby = new Lobby
                            {
                                Id = $"L{_seq++}",
                                Name = name.Length > 24 ? name[..24] : name,
                                LevelName = Str(msg, "levelName") ?? "unknown level",
                                Level = msg["level"]?.DeepClone(),
                                Seed = (long)Num(msg, "seed"),
                                Mp = Str(msg, "mp") ?? "",
                                Code = Bool(msg, "private") ? MintCode() : null,
                                OpenedAt = DateTimeOffset.UtcNow,
                                Host = ws,
                            };
                            Lobbies[lobby.Id] = lobby;
                            Hosting[ws] = lobby;
                            if (lobby.Code is not null) ByCode[lobby.Code] = lobby;
                        }
                    }
                    if (busy || lobby is null) await Send(ws, new JsonObject { ["t"] = "gone" });
                    else
                    {
                        Say("lobby-opened", lobby.Code is null ? lobby.Id : $"{lobby.Id} code={lobby.Code}");
                        await Send(ws, new JsonObject
                        {
                            ["t"] = "hosted",
                            ["id"] = lobby.Id,
                            // Null for a public lobby. The client shows it to
                            // the host to read out; nothing else ever sees it.
                            ["code"] = lobby.Code,
                        });
                    }
                }
                else if (t == "list")
                {
                    // SCOPED TO THE CALLER'S GAME. This used to return every
                    // lobby on the relay, so a player browsing one game saw
                    // another game's rooms as joinable buttons and found out by
                    // clicking. The client still filters on the token it gets
                    // back -- belt and braces, and it also covers a v1 relay --
                    // but a shared relay should not be shipping one game's
                    // lobby names to another game's players in the first place.
                    //
                    // A caller that sends no token gets an empty list rather
                    // than everything: the permissive reading of a missing
                    // field is how the unscoped behaviour would come back.
                    var mine = Str(msg, "mp") ?? "";
                    JsonArray list = new();
                    lock (Gate)
                    {
                        ReapExpired();
                        foreach (var l in Lobbies.Values)
                        {
                            if (l.Mp != mine || l.Code is not null) continue;
                            list.Add(new JsonObject
                            {
                                ["id"] = l.Id,
                                ["name"] = l.Name,
                                ["levelName"] = l.LevelName,
                                ["mp"] = l.Mp,
                            });
                        }
                    }
                    await Send(ws, new JsonObject { ["t"] = "lobbies", ["lobbies"] = list });
                }
                else if (t == "cancel")
                {
                    // Taking your own lobby down without closing the socket.
                    // There was no way to do this: a host who changed their mind
                    // had to disconnect, which also threw away the connection
                    // and the round-trip measurements taken on it.
                    var had = false;
                    lock (Gate)
                    {
                        if (Hosting.TryGetValue(ws, out var lobby)) { Remove(lobby); had = true; }
                    }
                    if (had) Say("lobby-cancelled");
                    await Send(ws, new JsonObject { ["t"] = "cancelled" });
                }
                else if (t == "bye")
                {
                    // LEAVING ON PURPOSE. A closed socket is all this relay
                    // otherwise sees, of a tunnel and of a player who chose to
                    // go alike, so it held the seat of somebody who had left
                    // and the player still there watched "waiting for them"
                    // for the whole ResumeWindow. `bye` says which it was: the
                    // same teardown a close does, at once, with no seat held.
                    //
                    // Answered by nothing, and the socket stays open; the
                    // client closes it straight after. No version gate, and
                    // no version bump: a relay from before this drops `bye`
                    // unread as it drops anything unknown, and a client from
                    // before it never sends one, so each side of a mixed pair
                    // gets the behaviour it had.
                    await Part(ws, deliberate: true);
                }
                else if (t == "spectate")
                {
                    if ((int)Num(msg, "v") != ProtocolVersion)
                    {
                        await Send(ws, new JsonObject { ["t"] = "mismatch" });
                        continue;
                    }
                    Match? watch = null;
                    var wrongGame = false;
                    int watchers = 0;
                    lock (Gate)
                    {
                        if (!Busy(ws)
                            && Matches.TryGetValue(Str(msg, "id") ?? "", out var found))
                        {
                            // Same gate as joining. A watcher runs the game's own
                            // simulation, so one on the wrong build watches a
                            // divergence rather than a match.
                            if (found.Mp != (Str(msg, "mp") ?? "")) wrongGame = true;
                            else
                            {
                                watch = found;
                                // Its own lobby goes, as it does for a socket
                                // that joins or takes a seat back. Left listed,
                                // it paired the stranger who joined it with a
                                // watcher.
                                if (Hosting.TryGetValue(ws, out var left)) Remove(left);
                                found.Watchers.Add(ws);
                                Watching[ws] = found;
                                watchers = found.Watchers.Count;
                            }
                        }
                    }
                    if (wrongGame) await Send(ws, new JsonObject { ["t"] = "mismatch" });
                    else if (watch is null) await Send(ws, new JsonObject { ["t"] = "gone" });
                    else
                    {
                        Say("watcher-joined", watch.Id);
                        // `you` is -1: a seat number nobody plays. A watcher that
                        // believed it were seat 0 would apply its own input.
                        await Send(ws, new JsonObject { ["t"] = "start", ["level"] = watch.Level?.DeepClone(), ["seed"] = watch.Seed, ["you"] = -1 });
                        await Tell(watch, watchers);
                    }
                }
                else if (t == "resume")
                {
                    if ((int)Num(msg, "v") != ProtocolVersion)
                    {
                        await Send(ws, new JsonObject { ["t"] = "mismatch" });
                        continue;
                    }
                    System.Net.WebSockets.WebSocket? partner = null;
                    string? fresh = null;
                    var since = (long)Num(msg, "since");
                    lock (Gate)
                    {
                        var token = Str(msg, "token") ?? "";
                        // Not for a socket already in a game, which includes
                        // one waiting on a seat of its own: a token for some
                        // other seat does not make it free to take it.
                        if (!Busy(ws)
                            && Vacancies.TryGetValue(token, out var vacancy)
                            && !vacancy.Closed
                            && vacancy.Mp == (Str(msg, "mp") ?? "")
                            && DateTimeOffset.UtcNow - vacancy.DroppedAt <= ResumeWindow)
                        {
                            Vacancies.Remove(token);
                            vacancy.Closed = true;
                            // The other way into a game, and the same lobby
                            // left behind: a player who dropped, opened a lobby
                            // on the new socket and then came back to their
                            // seat after all.
                            if (Hosting.TryGetValue(ws, out var left)) Remove(left);
                            partner = vacancy.Waiting;
                            Peers[ws] = partner;
                            Peers[partner] = ws;
                            // A new token for the seat, because the old one has been
                            // spent. Reusing it would leave a key to this seat in the
                            // hands of whoever last held it, for the rest of the match.
                            fresh = MintResumeToken();
                            ResumeTokens[ws] = fresh;
                            PlayingAs[ws] = vacancy.Mp;
                            // BACK IN THE MATCH, and not only back in the pair.
                            // The match is what the watchers hang off: it is
                            // where a frame finds them, where the seat on their
                            // copy is read from, who is told how many are
                            // watching, and what ends when a player leaves for
                            // good. This wrote none of it, so a returning
                            // player's frames reached their partner and nobody
                            // else -- and a watcher, who steps a tick only with
                            // both seats' input in hand, was frozen from the
                            // drop onwards.
                            //
                            // THE SEAT MOVES TOO. It is read off which socket
                            // the match has as A, so writing the entry alone
                            // tags a returning host as seat 1.
                            if (vacancy.Match is { } rejoined)
                            {
                                InMatch[ws] = rejoined;
                                if (ReferenceEquals(rejoined.A, partner)) rejoined.B = ws;
                                else rejoined.A = ws;
                            }
                        }
                    }
                    if (partner is null)
                    {
                        // Expired, wrong token, wrong game, or already taken. All the
                        // same answer: there is no seat here for you.
                        await Send(ws, new JsonObject { ["t"] = "gone" });
                    }
                    else
                    {
                        Say("seat-resumed");
                        await Send(ws, new JsonObject { ["t"] = "resumed", ["resume"] = fresh });
                        // The peer is asked to re-serve its own inputs from where the
                        // returning client stopped hearing them. The relay does not
                        // keep them and never did -- it does not know what an input is.
                        await Send(partner, new JsonObject { ["t"] = "peer-resumed", ["since"] = since });
                    }
                }
                else if (t == "join")
                {
                    // ALREADY PAIRED. Without this, a second join overwrote
                    // Peers[ws] and left the previous partner's entry pointing
                    // at a socket that no longer pointed back: that player was
                    // never sent peer-gone, so they sat in a stalled game with
                    // no error until they gave up, and the dead entry pinned
                    // both sockets in the dictionary. Reachable with two
                    // clicks on a lobby list that is still on screen.
                    if ((int)Num(msg, "v") != ProtocolVersion)
                    {
                        await Send(ws, new JsonObject { ["t"] = "mismatch" });
                        continue;
                    }
                    Lobby? lobby = null;
                    var mismatch = false;
                    string? hostResume = null;
                    string? guestResume = null;
                    lock (Gate)
                    {
                        ReapExpired();
                        // Inside the lock, for the same reason as `host`. A
                        // socket already in a game simply finds no lobby, and
                        // the existing `lobby is null` path answers `gone` —
                        // which the client already handles by re-listing.
                        if (Busy(ws)) { }
                        else
                        {
                            var code = Str(msg, "code");
                            var found = code is not null
                                ? (ByCode.TryGetValue(code, out var byCode) ? byCode : null)
                                : (Lobbies.TryGetValue(Str(msg, "id") ?? "", out var byId) ? byId : null);
                            // ITS OWN LOBBY is not a game to join. This paired
                            // the socket with itself: started twice, as seat 0
                            // and as seat 1, with every frame it sent coming
                            // straight back. Answered like a lobby that is not
                            // there, and nothing is changed, so the lobby is
                            // still open for somebody else.
                            if (found is not null && ReferenceEquals(found.Host, ws)) found = null;
                            if (found is not null)
                            {
                                if ((Str(msg, "mp") ?? "") != found.Mp) mismatch = true;
                                else
                                {
                                    lobby = found;
                                    Remove(found);
                                    // AND THE JOINER'S OWN, if it has one. A host
                                    // who then joined somebody else kept a lobby
                                    // on the list, and whoever joined that took
                                    // this socket away from the partner it had
                                    // just been given. Taken down only here, once
                                    // the join is certain: a join that is refused
                                    // changes nothing. A second `host` replaces a
                                    // first lobby in the same way.
                                    if (Hosting.TryGetValue(ws, out var left)) Remove(left);
                                    Peers[found.Host] = ws;
                                    Peers[ws] = found.Host;
                                    hostResume = MintResumeToken();
                                    guestResume = MintResumeToken();
                                    ResumeTokens[found.Host] = hostResume;
                                    ResumeTokens[ws] = guestResume;
                                    PlayingAs[found.Host] = found.Mp;
                                    PlayingAs[ws] = found.Mp;
                                    var match = new Match
                                    {
                                        Id = found.Id,
                                        Mp = found.Mp,
                                        // Kept so a spectator arriving later can be
                                        // started on the same payload and seed. It is
                                        // the lobby payload the relay already cloned,
                                        // not game state -- the relay still never sees
                                        // a tick.
                                        Level = found.Level?.DeepClone(),
                                        Seed = found.Seed,
                                        A = found.Host,
                                        B = ws,
                                    };
                                    Matches[match.Id] = match;
                                    InMatch[found.Host] = match;
                                    InMatch[ws] = match;
                                    _totalMatches++;
                                }
                            }
                        }
                    }
                    if (mismatch) { await Send(ws, new JsonObject { ["t"] = "mismatch" }); }
                    else if (lobby is null) { await Send(ws, new JsonObject { ["t"] = "gone" }); }
                    else
                    {
                        Say("match-started", lobby.Id);
                        // The resume token rides along with `start`. It is the seat's
                        // key: whoever presents it inside the window takes that seat
                        // back, so it goes to exactly one client and is never listed.
                        await Send(lobby.Host, new JsonObject { ["t"] = "start", ["level"] = lobby.Level?.DeepClone(), ["seed"] = lobby.Seed, ["you"] = 0, ["resume"] = hostResume });
                        await Send(ws, new JsonObject { ["t"] = "start", ["level"] = lobby.Level?.DeepClone(), ["seed"] = lobby.Seed, ["you"] = 1, ["resume"] = guestResume });
                    }
                }
                // Pure pass-through: 'again' asks to replay, 'restart'
                // carries the host's new seed, 'fp' is a state fingerprint the
                // two clients compare to catch a divergence. The relay reads
                // none of them — it never simulates anything.
                //
                // NOTE the rename: the play/pause resume is 'resume-play', because
                // 'resume' is now taking a seat back after a drop. Two unrelated
                // meanings on one message name is a bug waiting for the day both
                // are reachable at once.
                else if (t is "in" or "pause" or "resume-play" or "again" or "restart" or "fp")
                {
                    System.Net.WebSockets.WebSocket? peer;
                    List<System.Net.WebSockets.WebSocket>? watchers = null;
                    var seat = 0;
                    lock (Gate)
                    {
                        Peers.TryGetValue(ws, out peer);
                        if (peer is not null) _framesForwarded++;
                        if (InMatch.TryGetValue(ws, out var match) && match.Watchers.Count > 0)
                        {
                            watchers = new List<System.Net.WebSockets.WebSocket>(match.Watchers);
                            seat = ReferenceEquals(match.A, ws) ? 0 : 1;
                        }
                    }
                    if (peer is not null) await Send(peer, msg.DeepClone());
                    if (watchers is not null)
                    {
                        // TAGGED WITH THE SEAT, and only on the watchers' copy. A
                        // player knows which frames are theirs because they sent
                        // them; a watcher has no other way to tell one stream from
                        // the other, and putting both into the wrong seats is a
                        // deterministic replay of a different game.
                        foreach (var watcher in watchers)
                        {
                            var copy = msg.DeepClone();
                            copy["seat"] = seat;
                            await Send(watcher, copy);
                        }
                    }
                }
                // The signalling for a direct link between the two players
                // (docs/COOP-DIRECT.md): offers, answers, ICE candidates and the
                // consent hello. To the partner and to NOBODY ELSE: not copied to
                // watchers as the frames above are, because it carries the
                // players' addresses. Unpaired, it goes nowhere. Never read and
                // never logged; it counts against the rate limit and the size cap
                // like any frame, because those run before this.
                else if (t == "sig")
                {
                    System.Net.WebSockets.WebSocket? peer;
                    lock (Gate) { Peers.TryGetValue(ws, out peer); }
                    if (peer is not null) await Send(peer, msg.DeepClone());
                }
                else if (t == "ping")
                {
                    await Send(ws, new JsonObject { ["t"] = "pong", ["at"] = msg["at"]?.DeepClone() });
                }
            }
        }
        catch (Exception error)
        {
            // Still swallowed: a socket dying mid-receive is ordinary, and the
            // cleanup below is what matters. No longer silent, because "the
            // connection died" and "a NullReferenceException in the handshake"
            // used to look exactly the same from outside -- which is to say,
            // like nothing at all.
            Say("socket-error", error.GetType().Name);
        }
        finally
        {
            lock (Gate) _openSockets--;
            await Part(ws, deliberate: false);
            Say("socket-closed");
        }
    }

    /// <summary>
    /// Take a socket out of everything it is in: its lobby, its pair, any seat
    /// held for it, and the match it plays or watches; and tell whoever that
    /// leaves behind.
    ///
    /// Called when the socket closes, and when it says <c>bye</c>. The two
    /// differ in one thing. A socket that closes may be a tunnel, so its seat
    /// is held for <see cref="ResumeWindow"/> and its partner sent
    /// <c>peer-dropped</c>; one that said goodbye is not coming back, so its
    /// partner is sent <c>peer-gone</c> at once. Safe to call twice: a socket
    /// that said goodbye and then closed finds nothing left to take apart.
    /// </summary>
    private static async Task Part(System.Net.WebSockets.WebSocket ws, bool deliberate)
    {
        System.Net.WebSockets.WebSocket? peer = null;
        Vacancy? vacancy = null;
        Match? leftWatching = null;
        List<System.Net.WebSockets.WebSocket>? endedWatchers = null;
        var wasPlaying = false;
        lock (Gate)
        {
            if (Hosting.TryGetValue(ws, out var lobby)) Remove(lobby);
            if (Peers.TryGetValue(ws, out peer))
            {
                wasPlaying = true;
                Peers.Remove(ws);
                if (peer is not null) Peers.Remove(peer);
                // HOLD THE SEAT rather than end the match. A blip on a train
                // used to be final; the surviving player got peer-gone and the
                // run was unrecoverable even though their own state was intact.
                // Not for a goodbye: a player who left is not coming back.
                if (!deliberate && peer is not null && ResumeTokens.TryGetValue(ws, out var token) && ResumeWindow > TimeSpan.Zero)
                {
                    vacancy = new Vacancy
                    {
                        Token = token,
                        Mp = MpOf(peer),
                        Waiting = peer,
                        DroppedAt = DateTimeOffset.UtcNow,
                    };
                    Vacancies[token] = vacancy;
                }
            }
            ResumeTokens.Remove(ws);
            PlayingAs.Remove(ws);
            // A SEAT IS HELD FOR SOMEBODY: the player still connected. If
            // that was this socket, there is nobody left for the one coming
            // back to play with, and the seat goes with it. This socket left
            // Peers when its partner dropped, so nothing above looks at the
            // vacancy waiting on it -- and left standing, a `resume` inside
            // the window was answered `resumed` and paired with a socket
            // that had already closed. The returning player was never sent
            // `peer-gone` either: by every sign it could read it was back in
            // a match, and nobody was in it.
            //
            // A scan, and a short one: Vacancies only ever holds seats
            // dropped inside the last ResumeWindow.
            List<Vacancy>? abandoned = null;
            foreach (var held in Vacancies.Values)
            {
                if (ReferenceEquals(held.Waiting, ws)) (abandoned ??= new()).Add(held);
            }
            if (abandoned is not null)
            {
                wasPlaying = true;
                foreach (var held in abandoned)
                {
                    Vacancies.Remove(held.Token);
                    held.Closed = true;
                }
            }
            if (Watching.TryGetValue(ws, out var watched))
            {
                watched.Watchers.Remove(ws);
                Watching.Remove(ws);
                leftWatching = watched;
            }
            if (InMatch.TryGetValue(ws, out var mine))
            {
                InMatch.Remove(ws);
                // The match ends when a PLAYER goes for good, not when one
                // drops -- a held seat is still a match somebody is watching.
                // The seat remembers which, so that the match can end with
                // it if nobody comes back.
                if (vacancy is null) endedWatchers = End(mine);
                else vacancy.Match = mine;
            }
        }
        if (vacancy is not null)
        {
            Say("seat-vacant");
            await Send(vacancy.Waiting, new JsonObject { ["t"] = "peer-dropped", ["ms"] = (long)ResumeWindow.TotalMilliseconds });
            // A scoped delay rather than a background sweeper: it belongs to
            // one vacancy, cancels itself by finding the entry gone, and
            // cannot outlive the thing it is about.
            _ = ExpireVacancy(vacancy);
        }
        else if (peer is not null) await Send(peer, new JsonObject { ["t"] = "peer-gone" });
        if (leftWatching is not null) await Tell(leftWatching, leftWatching.Watchers.Count);
        if (endedWatchers is not null)
        {
            foreach (var watcher in endedWatchers) await Send(watcher, new JsonObject { ["t"] = "peer-gone" });
        }
        if (deliberate && wasPlaying) Say("player-left");
    }

    /// <summary>
    /// Tell both players how many people are watching.
    ///
    /// Small, and the feature is half-imaginary without it: nobody plays to an
    /// audience they cannot see.
    /// </summary>
    private static async Task Tell(Match match, int watchers)
    {
        var note = new JsonObject { ["t"] = "watchers", ["n"] = watchers };
        await Send(match.A, note.DeepClone());
        await Send(match.B, note.DeepClone());
    }

    /// <summary>
    /// End a match for everybody watching it: off the books, and each watcher
    /// forgotten, so the same socket can go and watch something else. Callers
    /// hold Gate, and send `peer-gone` to the sockets handed back once they
    /// have let go of it.
    ///
    /// One function because a match ends two ways -- a player leaves with no
    /// seat held, or a held seat runs out -- and the second was written
    /// without the watchers in it.
    /// </summary>
    private static List<System.Net.WebSockets.WebSocket> End(Match match)
    {
        Matches.Remove(match.Id);
        var watchers = new List<System.Net.WebSockets.WebSocket>(match.Watchers);
        foreach (var watcher in match.Watchers) Watching.Remove(watcher);
        match.Watchers.Clear();
        return watchers;
    }

    private static async Task ExpireVacancy(Vacancy vacancy)
    {
        await Task.Delay(ResumeWindow);
        List<System.Net.WebSockets.WebSocket>? watchers = null;
        lock (Gate)
        {
            if (vacancy.Closed) return;
            if (!Vacancies.TryGetValue(vacancy.Token, out var current) || !ReferenceEquals(current, vacancy)) return;
            Vacancies.Remove(vacancy.Token);
            vacancy.Closed = true;
            // AND FOR WHOEVER WAS WATCHING. This told the survivor and nobody
            // else, so the match stayed in Matches with one player in it and
            // its watchers sat in front of a frozen game until that player's
            // own socket closed.
            if (vacancy.Match is not null) watchers = End(vacancy.Match);
        }
        Say("seat-expired");
        await Send(vacancy.Waiting, new JsonObject { ["t"] = "peer-gone" });
        if (watchers is not null)
        {
            foreach (var watcher in watchers) await Send(watcher, new JsonObject { ["t"] = "peer-gone" });
        }
    }

    /// <summary>
    /// The pairing token a still-connected socket is playing under.
    ///
    /// Needed so a resume cannot move a player from one game into another's
    /// seat. Read off the vacancy rather than kept per socket, because the only
    /// moment it matters is the one where a seat is being taken back.
    /// </summary>
    private static readonly Dictionary<System.Net.WebSockets.WebSocket, string> PlayingAs = new();

    private static string MpOf(System.Net.WebSockets.WebSocket ws)
        => PlayingAs.TryGetValue(ws, out var mp) ? mp : "";

    /// <summary>
    /// Forget a lobby, from all three places it is indexed. Callers hold Gate.
    ///
    /// One function because there are three collections now and dropping a
    /// lobby from two of them leaves a join code that resolves to a room nobody
    /// is in -- the kind of bug that only appears once somebody uses a feature.
    /// </summary>
    private static void Remove(Lobby lobby)
    {
        Lobbies.Remove(lobby.Id);
        Hosting.Remove(lobby.Host);
        if (lobby.Code is not null) ByCode.Remove(lobby.Code);
    }

    // Reading a field must never take the connection down. A cast straight off
    // JsonNode throws when the value is the wrong KIND -- `{"name":123}` is
    // valid JSON that parses cleanly and then explodes on (string?) -- and the
    // throw escapes to the catch-all around the message loop, closing the
    // socket with nothing said to the client and nothing logged. The parse
    // failure two lines above it is deliberately tolerated with `continue`;
    // these now behave the same way, treating a wrong type as an absent value.
    private static string? Str(JsonNode? n, string key)
    {
        try { return n?[key]?.GetValue<string>(); }
        catch { return null; }
    }

    private static double Num(JsonNode? n, string key)
    {
        try { return n?[key]?.GetValue<double>() ?? 0; }
        catch { return 0; }
    }

    private static bool Bool(JsonNode? n, string key)
    {
        try { return n?[key]?.GetValue<bool>() ?? false; }
        catch { return false; }
    }
}
