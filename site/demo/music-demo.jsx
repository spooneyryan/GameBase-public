// The live demo on site/music.html: the real MusicStudio over a host that
// owns one song document — the smallest complete consumer of the designer,
// the role sfx-demo.jsx plays for the sound-effect designer. The player on
// the card is the one a game would hold; the designer has its own.
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { MusicStudio } from "@ccllc/studio";
import { createDefaultSong, createSongPlayer, sampleSong, songDuration, songEvents } from "@ccllc/arcade/song";
import "@ccllc/studio/styles.css";

function MusicDemo() {
  const [song, setSong] = useState(sampleSong);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [lastAction, setLastAction] = useState("is the sample song that ships with the package");
  // Created on first use: an AudioContext opened before a click is one the
  // browser leaves suspended.
  const playerRef = useRef(null);
  useEffect(() => () => playerRef.current?.destroy(), []);

  const stop = () => { playerRef.current?.stop(); setPlaying(false); };
  const toggle = () => {
    if (playing) { stop(); return; }
    if (!playerRef.current) playerRef.current = createSongPlayer({ onEnd: () => setPlaying(false) });
    setPlaying(playerRef.current.play(song, { loop: true }));
  };
  const replace = (next, action) => { stop(); setSong(next); setLastAction(action); };

  return (
    <div className="demo-card music-demo-host">
      <div className="demo-card-copy">
        <strong>{song.name || "Untitled"}</strong>
        <small>
          {song.bpm} bpm · {song.tracks.length} track{song.tracks.length === 1 ? "" : "s"} ·{" "}
          {songEvents(song).length} notes · {songDuration(song).toFixed(1)}s
        </small>
        <small>This document {lastAction}.</small>
        <div className="demo-actions">
          <button type="button" className="btn" onClick={toggle}>{playing ? "■ Stop" : "▶ Play it"}</button>
          <button type="button" className="btn" onClick={() => { stop(); setOpen(true); }}>Open the designer</button>
          <button type="button" className="btn" onClick={() => replace(sampleSong(), "is the sample song that ships with the package")}>Sample song</button>
          <button type="button" className="btn" onClick={() => replace(createDefaultSong("New Song"), "is a blank song: one track, two empty bars")}>Blank song</button>
        </div>
      </div>
      <details>
        <summary>The document it edits</summary>
        <pre>{JSON.stringify(song, null, 1)}</pre>
      </details>
      {open && (
        <MusicStudio
          song={structuredClone(song)}
          onApply={(next) => { setSong(next); setLastAction("was saved from the designer"); setOpen(false); }}
          onCancel={() => setOpen(false)}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById("music-demo")).render(<MusicDemo />);
