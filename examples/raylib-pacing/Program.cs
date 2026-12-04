// The native pacing probe — pacing-demo.html's twin, in the stack a native
// GameBase shell would use: Raylib-cs bindings over NativeAOT.
//
// Everything here deliberately mirrors the browser demo one-for-one: the same
// constant-motion scene (orbits, bouncers, a wrapping scroller), the same
// fixed-step accumulator with the same clamps as core/loop, a straight C#
// port of render/motion's interpolator and core/pacing's monitor, drawn twice
// — raw poses left, interpolated poses right. Run both on the same display
// and the comparison is about the platforms, not the content.
//
// What it exists to measure:
//   - the exe size and working set of a NativeAOT 2D game (shown in the HUD);
//   - frame pacing with no browser compositor in the way — median, p95, p99,
//     worst, and a log of broken-cadence frames with their cause.
//
// Keys: 1/2/3 pick a 30/60/120 Hz simulation, SPACE burns one 30 ms frame
// (logs as "work"), G toggles per-frame allocation until the collector
// hiccups, ESC quits. `PacingProbe --seconds 10` runs unattended and prints
// the summary to stdout, which is how an agent reads it without eyes.

using System.Globalization;
using System.Numerics;
using System.Runtime;
using Raylib_cs;
using static Raylib_cs.Raylib;

namespace RaylibPacing;

/// <summary>C# port of @ccllc/arcade render/motion — drawing between ticks.</summary>
internal sealed class MotionInterpolator
{
    private sealed class Pose
    {
        public double Px, Py, Cx, Cy;
        public long Tick;
    }

    private readonly Dictionary<int, Pose> poses = new();
    private long tick;

    public void Begin()
    {
        tick += 1;
        if ((tick & 127) == 0)
        {
            // Same sweep as the JS: anything gone longer than a tick would
            // snap anyway; dropping it keeps a long session from hoarding.
            List<int>? stale = null;
            foreach (var (id, pose) in poses)
                if (pose.Tick < tick - 2) (stale ??= new List<int>()).Add(id);
            if (stale != null) foreach (var id in stale) poses.Remove(id);
        }
    }

    public void Put(int id, double x, double y)
    {
        if (!poses.TryGetValue(id, out var pose))
        {
            poses[id] = new Pose { Px = x, Py = y, Cx = x, Cy = y, Tick = tick };
            return;
        }
        if (pose.Tick == tick - 1)
        {
            pose.Px = pose.Cx;
            pose.Py = pose.Cy;
        }
        else
        {
            // A missed tick is not continuous motion — snap, never streak.
            pose.Px = x;
            pose.Py = y;
        }
        pose.Cx = x;
        pose.Cy = y;
        pose.Tick = tick;
    }

    public Vector2 At(int id, double alpha, Vector2 fallback)
    {
        if (!poses.TryGetValue(id, out var pose)) return fallback;
        return new Vector2(
            (float)(pose.Px + (pose.Cx - pose.Px) * alpha),
            (float)(pose.Py + (pose.Cy - pose.Py) * alpha));
    }

    public void Clear()
    {
        poses.Clear();
        tick = 0;
    }
}

/// <summary>C# port of @ccllc/arcade core/pacing — every frame's delta, the
/// tail of the distribution, and the frames that broke cadence.</summary>
internal sealed class PacingMonitor
{
    public readonly record struct Hiccup(double AtMs, double Ms, double Frames, double? WorkMs, string Cause);

    private const int MaxSamples = 720;
    private const double HiccupRatio = 1.5;
    private const int MaxHiccups = 32;
    private const double WarmUpMs = 1000;
    private const double ResetAfterMs = 1000;
    private const double WorkShare = 0.5;

    private readonly double[] samples = new double[MaxSamples];
    private readonly List<Hiccup> hiccups = new();
    private int count;
    private int cursor;
    private double last = double.NaN;
    private double warmUpStart = double.NaN;
    private double cachedMedian;
    private int sinceMedian;
    private long totalFrames;
    private long totalHiccups;
    private double recordedMs;

    public void Frame(double timestampMs, double? workMs)
    {
        if (double.IsNaN(last))
        {
            last = timestampMs;
            if (double.IsNaN(warmUpStart)) warmUpStart = timestampMs;
            return;
        }
        var delta = timestampMs - last;
        last = timestampMs;
        if (delta <= 0) return;
        if (delta >= ResetAfterMs)
        {
            warmUpStart = timestampMs; // a stall is not a frame
            return;
        }
        if (timestampMs - warmUpStart < WarmUpMs) return;

        samples[cursor] = delta;
        cursor = (cursor + 1) % samples.Length;
        if (count < samples.Length) count += 1;
        totalFrames += 1;
        recordedMs += delta;

        sinceMedian += 1;
        if (cachedMedian == 0 || sinceMedian >= 30) RefreshMedian();

        if (cachedMedian > 0 && delta > cachedMedian * HiccupRatio)
        {
            totalHiccups += 1;
            var cause = workMs is null ? "unknown"
                : workMs >= delta * WorkShare ? "work" : "external";
            hiccups.Add(new Hiccup(timestampMs, delta, delta / cachedMedian, workMs, cause));
            if (hiccups.Count > MaxHiccups) hiccups.RemoveAt(0);
        }
    }

    private double[] SortedCopy()
    {
        var sorted = new double[count];
        Array.Copy(samples, sorted, count);
        Array.Sort(sorted);
        return sorted;
    }

    private void RefreshMedian()
    {
        var sorted = SortedCopy();
        cachedMedian = Median(sorted);
        sinceMedian = 0;
    }

    private static double Median(double[] sorted)
    {
        if (sorted.Length == 0) return 0;
        var middle = sorted.Length / 2;
        return sorted.Length % 2 == 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    }

    private static double Percentile(double[] sorted, double fraction)
    {
        if (sorted.Length == 0) return 0;
        var index = Math.Min(sorted.Length - 1, (int)Math.Ceiling(fraction * sorted.Length) - 1);
        return sorted[Math.Max(0, index)];
    }

    public (double MedianMs, double P95Ms, double P99Ms, double WorstMs, double Hz,
            long HiccupCount, double HiccupsPerMinute, int SampleCount) Stats
    {
        get
        {
            var sorted = SortedCopy();
            var median = Median(sorted);
            return (
                median,
                Percentile(sorted, 0.95),
                Percentile(sorted, 0.99),
                sorted.Length > 0 ? sorted[^1] : 0,
                median > 0 ? 1000 / median : 0,
                totalHiccups,
                recordedMs > 0 ? totalHiccups * 60000 / recordedMs : 0,
                count);
        }
    }

    public IReadOnlyList<Hiccup> Hiccups => hiccups;
}

internal static class Program
{
    // The browser demo's scene, verbatim.
    private const int W = 420;
    private const int H = 420;

    private readonly record struct Orbit(int Id, double Radius, double Speed, double Phase, float Size, Color Tint);

    private sealed class Bouncer
    {
        public int Id;
        public double X, Y, Vx, Vy;
        public float Size;
        public Color Tint;
    }

    private sealed class Block
    {
        public int Id;
        public double X, Y, V;
        public float Size;
    }

    private static readonly Color Background = new(11, 13, 18, 255);
    private static readonly Color CanvasFill = new(16, 20, 29, 255);
    private static readonly Color CanvasLine = new(30, 44, 66, 255);
    private static readonly Color TextDim = new(127, 139, 163, 255);
    private static readonly Color TextMain = new(215, 219, 228, 255);
    private static readonly Color WorkTint = new(224, 164, 88, 255);
    private static readonly Color ExternalTint = new(111, 168, 255, 255);

    private static double elapsed;

    private static void Main(string[] args)
    {
        // Sub-millisecond gen-0 pauses instead of opportunistic full stops —
        // the GC posture a native shell would actually ship with.
        GCSettings.LatencyMode = GCLatencyMode.SustainedLowLatency;

        double? runSeconds = null;
        for (var i = 0; i < args.Length - 1; i++)
            if (args[i] == "--seconds" && double.TryParse(args[i + 1], NumberStyles.Float, CultureInfo.InvariantCulture, out var seconds))
                runSeconds = seconds;

        var orbits = new Orbit[5];
        var palette = new[]
        {
            new Color(63, 169, 245, 255), new Color(224, 103, 74, 255), new Color(46, 204, 113, 255),
            new Color(241, 196, 15, 255), new Color(176, 124, 247, 255),
        };
        for (var i = 0; i < orbits.Length; i++)
            orbits[i] = new Orbit(i, 60 + i * 32, (i % 2 == 1 ? -1 : 1) * (0.8 + i * 0.25), i * Math.PI * 2 / 5, 9, palette[i]);

        var bouncers = new[]
        {
            new Bouncer { Id = 10, X = 40, Y = 60, Vx = 260, Vy = 0, Size = 8, Tint = new Color(236, 240, 241, 255) },
            new Bouncer { Id = 11, X = 200, Y = 300, Vx = 180, Vy = 140, Size = 8, Tint = new Color(224, 103, 74, 255) },
        };

        var scroller = new Block[6];
        for (var i = 0; i < scroller.Length; i++)
            scroller[i] = new Block { Id = 20 + i, X = i * W / 6.0, Y = H - 26, V = 150, Size = 7 };

        var motion = new MotionInterpolator();
        var pacing = new PacingMonitor();

        SetTraceLogLevel(TraceLogLevel.Warning);
        SetConfigFlags(ConfigFlags.VSyncHint);
        InitWindow(1360, 520, "GameBase native pacing probe — Raylib-cs + NativeAOT");

        var fixedStep = 1.0 / 60;
        double accumulator = 0;
        var last = GetTime();
        double lastWorkMs = 0;
        var stepCounts = new int[120];
        var stepCursor = 0;
        var spikeArmed = false;
        var garbageOn = false;
        var garbageHeap = new List<object>();
        var started = GetTime();

        var exeBytes = 0L;
        try { exeBytes = new FileInfo(Environment.ProcessPath!).Length; } catch { /* HUD detail only */ }

        while (!WindowShouldClose())
        {
            var now = GetTime();
            if (runSeconds is not null && now - started >= runSeconds) break;

            // --- the accumulator, with core/loop's clamps ---
            var dt = Math.Min(now - last, 0.25);
            last = now;
            if (dt < 0) dt = 0;
            accumulator += dt;

            if (IsKeyPressed(KeyboardKey.One)) { fixedStep = 1.0 / 30; accumulator = 0; motion.Clear(); }
            if (IsKeyPressed(KeyboardKey.Two)) { fixedStep = 1.0 / 60; accumulator = 0; motion.Clear(); }
            if (IsKeyPressed(KeyboardKey.Three)) { fixedStep = 1.0 / 120; accumulator = 0; motion.Clear(); }
            if (IsKeyPressed(KeyboardKey.Space)) spikeArmed = true;
            if (IsKeyPressed(KeyboardKey.G)) { garbageOn = !garbageOn; if (!garbageOn) garbageHeap.Clear(); }

            var workStart = GetTime();
            var steps = 0;
            while (accumulator >= fixedStep && steps < 8)
            {
                if (spikeArmed)
                {
                    spikeArmed = false;
                    var burnUntil = GetTime() + 0.030;
                    while (GetTime() < burnUntil) { /* one deliberately lost frame */ }
                }
                if (garbageOn)
                {
                    for (var i = 0; i < 2000; i++) garbageHeap.Add(new[] { i, i + 1, i + 2 });
                    if (garbageHeap.Count > 100_000) garbageHeap.Clear();
                }

                StepSim(fixedStep, bouncers, scroller);
                motion.Begin();
                foreach (var orbit in orbits)
                {
                    var pose = OrbitPose(orbit, elapsed);
                    motion.Put(orbit.Id, pose.X, pose.Y);
                }
                foreach (var ball in bouncers) motion.Put(ball.Id, ball.X, ball.Y);
                foreach (var block in scroller) motion.Put(block.Id, block.X, block.Y);
                accumulator -= fixedStep;
                steps += 1;
            }
            if (steps == 8) accumulator = 0; // discard what cannot be simulated
            var alpha = accumulator / fixedStep;

            // The timestamp plays rAF's role; the work time is last frame's,
            // measured up to the buffer swap — the vsync wait inside
            // EndDrawing is the display's time, not this program's.
            pacing.Frame(now * 1000, lastWorkMs);
            stepCounts[stepCursor] = steps;
            stepCursor = (stepCursor + 1) % stepCounts.Length;

            BeginDrawing();
            ClearBackground(Background);

            DrawScene(12, 10, orbits, bouncers, scroller, (id, current) => current);
            DrawScene(452, 10, orbits, bouncers, scroller, (id, current) => motion.At(id, alpha, current));
            DrawText("RAW - POSES HELD AT SIMULATION RATE", 12, H + 16, 10, TextDim);
            DrawText("INTERPOLATED - POSES AT DISPLAY RATE", 452, H + 16, 10, TextDim);

            DrawHud(900, 14, pacing, stepCounts, fixedStep, garbageOn, exeBytes);

            lastWorkMs = (GetTime() - workStart) * 1000;
            EndDrawing();
        }

        var stats = pacing.Stats;
        Console.WriteLine("pacing probe summary");
        Console.WriteLine($"  display    ~{stats.Hz:0} Hz (median {stats.MedianMs:0.00} ms over {stats.SampleCount} frames)");
        Console.WriteLine($"  tail       p95 {stats.P95Ms:0.00} ms  p99 {stats.P99Ms:0.00} ms  worst {stats.WorstMs:0.00} ms");
        Console.WriteLine($"  hiccups    {stats.HiccupCount} ({stats.HiccupsPerMinute:0.0}/min)");
        foreach (var hiccup in pacing.Hiccups)
            Console.WriteLine($"    {hiccup.Ms:0.0} ms ({hiccup.Frames:0.0} frames) - {hiccup.Cause}" +
                (hiccup.WorkMs is null ? "" : $" (work {hiccup.WorkMs:0.0} ms)"));
        Console.WriteLine($"  exe        {exeBytes / 1024.0 / 1024.0:0.0} MB");
        Console.WriteLine($"  working set {Environment.WorkingSet / 1024.0 / 1024.0:0.0} MB");

        CloseWindow();
    }

    private static void StepSim(double dt, Bouncer[] bouncers, Block[] scroller)
    {
        elapsed += dt;
        foreach (var ball in bouncers)
        {
            ball.X += ball.Vx * dt;
            ball.Y += ball.Vy * dt;
            if (ball.X < ball.Size) { ball.X = ball.Size; ball.Vx = -ball.Vx; }
            if (ball.X > W - ball.Size) { ball.X = W - ball.Size; ball.Vx = -ball.Vx; }
            if (ball.Y < ball.Size) { ball.Y = ball.Size; ball.Vy = -ball.Vy; }
            if (ball.Y > H - ball.Size) { ball.Y = H - ball.Size; ball.Vy = -ball.Vy; }
        }
        foreach (var block in scroller)
        {
            block.X += block.V * dt;
            if (block.X > W + block.Size) block.X -= W + block.Size * 2;
        }
    }

    private static Vector2 OrbitPose(in Orbit orbit, double at)
    {
        var angle = orbit.Phase + orbit.Speed * at;
        return new Vector2(
            (float)(W / 2.0 + Math.Cos(angle) * orbit.Radius),
            (float)(H / 2.0 - 60 + Math.Sin(angle) * orbit.Radius));
    }

    private static void DrawScene(int originX, int originY, Orbit[] orbits, Bouncer[] bouncers, Block[] scroller,
        Func<int, Vector2, Vector2> poseOf)
    {
        var origin = new Vector2(originX, originY);
        DrawRectangle(originX, originY, W, H, CanvasFill);
        DrawRectangleLines(originX, originY, W, H, CanvasLine);
        DrawCircleLines(originX + W / 2, originY + H / 2 - 60, 28, CanvasLine);

        foreach (var orbit in orbits)
        {
            var pose = poseOf(orbit.Id, OrbitPose(orbit, elapsed));
            DrawCircleV(origin + pose, orbit.Size, orbit.Tint);
        }
        foreach (var ball in bouncers)
        {
            var pose = poseOf(ball.Id, new Vector2((float)ball.X, (float)ball.Y));
            DrawCircleV(origin + pose, ball.Size, ball.Tint);
        }
        foreach (var block in scroller)
        {
            var pose = poseOf(block.Id, new Vector2((float)block.X, (float)block.Y));
            DrawRectangleV(origin + pose - new Vector2(block.Size, block.Size),
                new Vector2(block.Size * 2, block.Size * 2), TextDim);
        }
    }

    private static void DrawHud(int x, int y, PacingMonitor pacing, int[] stepCounts,
        double fixedStep, bool garbageOn, long exeBytes)
    {
        var stats = pacing.Stats;
        var line = y;
        void Row(string label, string value, Color? tint = null)
        {
            DrawText(label, x, line, 20, TextDim);
            DrawText(value, x + 170, line, 20, tint ?? TextMain);
            line += 26;
        }

        DrawText("NATIVE PACING PROBE", x, line, 20, TextMain);
        line += 32;
        Row("display", stats.Hz > 0 ? $"~{stats.Hz:0} Hz" : "--");
        Row("median", stats.MedianMs > 0 ? $"{stats.MedianMs:0.0} ms" : "--");
        Row("p95 / p99", stats.MedianMs > 0 ? $"{stats.P95Ms:0.0} / {stats.P99Ms:0.0} ms" : "--");
        Row("worst", stats.MedianMs > 0 ? $"{stats.WorstMs:0.0} ms" : "--");
        Row("hiccups", $"{stats.HiccupCount} ({stats.HiccupsPerMinute:0.0}/min)");

        int zero = 0, one = 0, more = 0;
        foreach (var steps in stepCounts)
        {
            if (steps == 0) zero += 1;
            else if (steps == 1) one += 1;
            else more += 1;
        }
        Row("steps/frame", $"0x:{zero} 1x:{one} 2+x:{more}");
        Row("sim rate", $"{1 / fixedStep:0} Hz");
        Row("exe", exeBytes > 0 ? $"{exeBytes / 1024.0 / 1024.0:0.0} MB" : "--");
        Row("working set", $"{Environment.WorkingSet / 1024.0 / 1024.0:0.0} MB");
        Row("gc gen0/1/2", $"{GC.CollectionCount(0)}/{GC.CollectionCount(1)}/{GC.CollectionCount(2)}");

        line += 6;
        DrawText("recent hiccups", x, line, 20, TextDim);
        line += 26;
        var recent = pacing.Hiccups;
        for (var i = recent.Count - 1; i >= 0 && i >= recent.Count - 5; i--)
        {
            var hiccup = recent[i];
            var tint = hiccup.Cause == "work" ? WorkTint : hiccup.Cause == "external" ? ExternalTint : TextMain;
            DrawText($"{hiccup.Ms:0.0} ms ({hiccup.Frames:0.0} fr) {hiccup.Cause}", x, line, 20, tint);
            line += 24;
        }

        line += 8;
        DrawText("1/2/3 sim rate   SPACE 30 ms spike", x, line, 20, TextDim);
        line += 24;
        DrawText($"G garbage [{(garbageOn ? "ON" : "off")}]   ESC quit", x, line, 20, garbageOn ? WorkTint : TextDim);
    }
}
