"use client";

// The tileset designer: collision shapes and flags painted onto a tileset,
// with a preview that draws exactly what the collision core will honour —
// a slope's surface line is `tileSurfaceAt`'s own answer, so what you see
// is what a boot lands on. The document is @ccllc/arcade/runnjump's; this
// file owns only the surface.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  TILE_SHAPES,
  normalizeTileset,
  tileSurfaceAt,
  type TileDef,
  type TilesetDef,
  type TileShape,
} from "@ccllc/arcade/runnjump";
import type { SpriteAsset } from "@ccllc/arcade/sprite";
import { drawChecker, drawSpriteAsset } from "./render.js";
import { Field, RangeControl } from "./controls.js";
import { editorBindings, useKeymap } from "./hooks.js";
import { CommitFooter, NameField, useDirty, useDirtyGuard, useUnloadGuard } from "./Chrome.js";

export interface TilesetStudioProps {
  tileset: TilesetDef;
  tileSize: number;
  /** Sprites a tile may name for its look. Optional — shapes preview regardless. */
  assets?: SpriteAsset[];
  onSave: (tileset: TilesetDef) => void;
  onCancel: () => void;
}

export function TilesetStudio({ tileset, tileSize, assets = [], onSave, onCancel }: TilesetStudioProps) {
  const [draft, setDraft] = useState<TilesetDef>(() => structuredClone(tileset));
  const [selected, setSelected] = useState(1);
  const dirty = useDirty(draft);
  const save = () => onSave(normalizeTileset(draft, tileSize));
  const cancel = useDirtyGuard({ dirty, name: draft.name, onCancel });
  useUnloadGuard(dirty);
  useKeymap(editorBindings({ onCancel: cancel, save }));
  const tile = draft.tiles[Math.min(selected, draft.tiles.length - 1)];
  const assetById = useMemo(() => new Map(assets.map((asset) => [asset.id, asset])), [assets]);

  const patchTile = (patch: Partial<TileDef>) => {
    if (!tile) return;
    const tiles = draft.tiles.slice();
    tiles[selected] = { ...tile, ...patch };
    setDraft({ ...draft, tiles });
  };

  return (
    <div className="studio-backdrop">
      <div className="sprite-studio">
        <header>
          <div>
            <span>TILESET</span>
            <strong>index {selected} of {draft.tiles.length} — indices are the contract; append, never reorder</strong>
          </div>
          <div style={{ flexDirection: "row", gap: 6 }}>
            <NameField value={draft.name} dirty={dirty} onChange={(value) => setDraft({ ...draft, name: value })} />
          </div>
        </header>

        <div className="studio-toolbar">
          <div className="studio-tools" style={{ flexWrap: "wrap", maxWidth: "70%" }}>
            {draft.tiles.map((entry, index) => (
              <button
                key={index}
                type="button"
                className={index === selected ? "active" : ""}
                title={`${index}: ${entry.name}`}
                onClick={() => setSelected(index)}
                disabled={index === 0}
              >{index === 0 ? "air" : `${index} ${entry.name}`}</button>
            ))}
            <button
              type="button"
              onClick={() => {
                const template = draft.tiles[1] ?? draft.tiles[0];
                if (!template) return;
                const tiles = [...draft.tiles, { ...template, name: `tile ${draft.tiles.length}` }];
                setDraft({ ...draft, tiles });
                setSelected(tiles.length - 1);
              }}
            >+ Tile</button>
          </div>
        </div>

        {tile && selected > 0 && (
          <div className="studio-layout" style={{ gridTemplateColumns: "minmax(0, 1fr) 260px" }}>
            <div style={{ overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 8, maxWidth: 420 }}>
              <Field label="name">
                <input value={tile.name} onChange={(event) => patchTile({ name: event.target.value })} />
              </Field>
              <Field label="shape">
                <select value={tile.shape} onChange={(event) => patchTile({ shape: event.target.value as TileShape })}>
                  {TILE_SHAPES.map((shape) => <option key={shape}>{shape}</option>)}
                </select>
              </Field>
              <Field label="surface">
                <select value={tile.surface} onChange={(event) => patchTile({ surface: event.target.value as TileDef["surface"] })}>
                  <option>normal</option><option>ice</option><option>mud</option>
                </select>
              </Field>
              {tile.shape === "slope" && (
                <>
                  <RangeControl label="floor at left edge" value={tile.slope.left} min={0} max={tileSize} step={1}
                    onChange={(value) => patchTile({ slope: { ...tile.slope, left: value } })} />
                  <RangeControl label="floor at right edge" value={tile.slope.right} min={0} max={tileSize} step={1}
                    onChange={(value) => patchTile({ slope: { ...tile.slope, right: value } })} />
                </>
              )}
              {tile.shape === "conveyor" && (
                <RangeControl label="belt speed" value={tile.conveyor} min={-240} max={240} step={10} unit=" px/s"
                  onChange={(value) => patchTile({ conveyor: value })} />
              )}
              {tile.shape === "bounce" && (
                <RangeControl label="bounce power" value={tile.bouncePower} min={0} max={1200} step={20} unit=" px/s"
                  onChange={(value) => patchTile({ bouncePower: value })} />
              )}
              {tile.shape === "hazard" && (
                <RangeControl label="damage" value={tile.damage} min={0} max={99} step={1}
                  onChange={(value) => patchTile({ damage: value })} />
              )}
              <Field label="sprite">
                <select value={tile.sprite} onChange={(event) => patchTile({ sprite: event.target.value })}>
                  <option value="">(drawn shape)</option>
                  {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
                </select>
              </Field>
            </div>
            <aside style={{ borderLeft: "1px solid #29414c", padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ color: "#6f8994", fontSize: 9 }}>WHAT COLLIDES — the core's own surface</span>
              <TilePreview tile={tile} tileSize={tileSize} asset={assetById.get(tile.sprite)} />
            </aside>
          </div>
        )}

        <CommitFooter onCancel={cancel} onSave={save} left={<span style={{ color: "#607d89", fontSize: 9 }}>Index 0 is always air. Grids reference tiles by index, so removing one breaks every level that painted it.</span>} />
      </div>
    </div>
  );
}

function TilePreview({ tile, tileSize, asset }: { tile: TileDef; tileSize: number; asset?: SpriteAsset }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const context = canvas.getContext("2d")!;
    const scale = canvas.width / tileSize;
    context.setTransform(1, 0, 0, 1, 0, 0);
    drawChecker(context, canvas.width, canvas.height, 16);
    if (asset) {
      context.save();
      drawSpriteAsset(context, asset, canvas.width);
      context.restore();
    }
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.lineWidth = 2 / scale;
    // The collision truth, over whatever the look is.
    if (tile.shape === "slope") {
      context.strokeStyle = "#64e3ff";
      context.beginPath();
      context.moveTo(0, tileSurfaceAt(tile, 0, tileSize));
      context.lineTo(tileSize, tileSurfaceAt(tile, tileSize - 1, tileSize));
      context.stroke();
      context.fillStyle = "rgba(100,227,255,.18)";
      context.beginPath();
      context.moveTo(0, tileSurfaceAt(tile, 0, tileSize));
      context.lineTo(tileSize, tileSurfaceAt(tile, tileSize - 1, tileSize));
      context.lineTo(tileSize, tileSize);
      context.lineTo(0, tileSize);
      context.fill();
    } else if (tile.shape === "oneWay" || tile.shape === "ladder") {
      context.strokeStyle = "#eaff62";
      context.beginPath();
      context.moveTo(0, 1 / scale);
      context.lineTo(tileSize, 1 / scale);
      context.stroke();
    } else if (tile.shape === "solid" || tile.shape === "breakable" || tile.shape === "bounce" || tile.shape === "conveyor") {
      context.strokeStyle = "#64e3ff";
      context.fillStyle = "rgba(100,227,255,.14)";
      context.fillRect(0, 0, tileSize, tileSize);
      context.strokeRect(1 / scale, 1 / scale, tileSize - 2 / scale, tileSize - 2 / scale);
    } else if (tile.shape === "hazard") {
      context.strokeStyle = "#ff45df";
      context.strokeRect(1 / scale, 1 / scale, tileSize - 2 / scale, tileSize - 2 / scale);
    }
  }, [tile, tileSize, asset]);
  return <canvas ref={ref} width={208} height={208} style={{ width: "100%", imageRendering: "pixelated" }} />;
}
