"use client";

import { ImageEditor } from "./ImageEditor.js";
import { RasterEditor } from "./RasterEditor.js";
import { VectorEditor } from "./VectorEditor.js";
import type { StudioProps } from "./types.js";

/**
 * The one component a host app needs: a full-screen modal that opens the
 * right editor for the asset's kind and reports back through onSave/onCancel.
 * Styling comes from "@ccllc/studio/styles.css", which the host imports once.
 *
 * Three kinds since 2026-08-31. The dispatch is a switch on `kind` rather
 * than a chain of ternaries now that there are three, which is also the
 * shape that makes a fourth cost one line and no re-reading.
 */
export function SpriteStudio(props: StudioProps) {
  const { asset } = props;
  return <div className="studio-backdrop">
    {asset.kind === "raster" ? <RasterEditor {...props} asset={asset} />
      : asset.kind === "image" ? <ImageEditor {...props} asset={asset} />
        : <VectorEditor {...props} asset={asset} />}
  </div>;
}
