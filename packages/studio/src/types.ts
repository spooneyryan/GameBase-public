import type { SpriteAsset } from "@ccllc/arcade/shmup";

// The whole public API of both editors. The host owns persistence entirely:
// it hands in an asset, and gets the edited copy back on save or nothing on
// cancel. Nothing here knows about levels, storage or the game.
export interface StudioProps {
  asset: SpriteAsset;
  onSave: (asset: SpriteAsset) => void;
  onCancel: () => void;
}

export const makeId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
