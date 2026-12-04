# The native pacing probe

`pacing-demo.html`'s twin, in the stack a native GameBase shell would use:
**Raylib-cs bindings, published self-contained** (NativeAOT when the machine
has the toolchain — see below). Same scene, same fixed-step accumulator with
`core/loop`'s clamps, straight C# ports of `render/motion`'s interpolator and
`core/pacing`'s monitor, drawn twice — raw poses left, interpolated right —
so the browser and a native window can be compared on identical content.

It exists to answer two questions with numbers instead of adjectives, both
measured 2026-09-01 on a 5120x1440 G9 at 120 Hz, GTX 1080 Ti, windowed vsync:

1. **How small is a native 2D game without an engine?** NativeAOT:
   **1.1 MB exe + 1.7 MB raylib.dll — 2.8 MB shipped**, 65 MB working set
   (GPU driver allocations dominate; the managed half is small). The
   trimmed self-contained fallback, for a machine without the C++
   toolchain: one 11.3 MB file, ~80 MB working set.
2. **How solid is native frame pacing?** Median 8.33 ms, p95 8.37, p99
   8.44, worst 13.0 across the probe runs, hiccups zero-to-one (the one:
   13 ms, `external`, 0.1 ms work — the OS, not the program) — against the
   browser's same-scene baseline of p99 8.4 ms with occasional 12–15 ms
   `external` compositor blips.

## Run it

```
dotnet run -c Release
```

Keys: `1`/`2`/`3` pick a 30/60/120 Hz simulation (30 makes the raw-vs-
interpolated difference impossible to miss), `SPACE` burns one 30 ms frame
(logs as `work`), `G` toggles per-frame allocation until the collector
hiccups, `ESC` quits. `--seconds 10` runs unattended and prints the summary
to stdout, which is how an agent reads it without eyes.

## Publish it

```
dotnet publish -c Release -r win-x64
```

The csproj sets `PublishAot`. NativeAOT needs the MSVC linker **and the
Windows SDK libraries**. On a healthy machine the command above is all of
it.

**If the link step fails with garbled linker paths**, the ilcompiler's
`findvcvarsall.bat` discovery is being poisoned — on this repository's dev
machine, a *partial* VS 2022 install (a `link.exe` but no `vcvarsall.bat`
and no C++ libs) plus a noisy 2019 `vcvarsall` corrupted the captured
output. The bypass is the escape hatch the targets provide: put a real
MSVC `bin\Hostx64\x64` on `PATH`, point `LIB` at the MSVC `lib\x64` plus
the SDK `um\x64` and `ucrt\x64` folders, and publish with
`/p:IlcUseEnvironmentalTools=true`, which tells the targets to trust the
environment instead of discovering one.

A machine with no C++ toolchain at all can still ship the trimmed
self-contained build — same pacing behaviour, bigger file, JIT in the
process:

```
dotnet publish -c Release -r win-x64 /p:PublishAot=false /p:SelfContained=true /p:PublishSingleFile=true /p:PublishTrimmed=true /p:IncludeNativeLibrariesForSelfExtract=true /p:EnableCompressionInSingleFile=true -o publish-trimmed
```

## What this is not

Not a product and not in `GameBase.sln` on purpose. It draws five circles —
it proves the platform's floor (size, pacing, GC posture), not a game. The
step after this one, if the native path advances, is a real simulation — the
`maze` world is the planned first port — behind the same instrumentation.
