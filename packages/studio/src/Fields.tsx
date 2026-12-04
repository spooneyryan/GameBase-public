"use client";

// A property panel rendered from a schema, which is the half of `core/fields`
// React consumers need.
//
// The other half is an imperative renderer for the games with no bundler, and
// it lives in those games — this package compiles JSX, which is exactly why the
// import-map games cannot consume it. Two renderers over one schema is the
// whole point: the labels, steps, units, decimals and conditional visibility
// are stated once, and three of twenty-five sfx fields had already drifted
// between two hand-written copies before anybody compared them.
//
// What this deliberately does NOT do is take over a designer's layout.
// `SfxStudio` pairs particular sliders in a `pattern-grid` because that is the
// designer's judgement about which knobs belong side by side, and a generic
// renderer that flattened that would be a downgrade. So `FieldControl` renders
// one row, and a panel that wants to lay rows out itself does.

import { useCallback } from "react";
import type { FieldSchema, FieldSpec } from "@ccllc/arcade/core";
import { Field, RangeControl, Toggle } from "./controls.js";

export interface FieldControlProps {
  schema: FieldSchema;
  /** The document being edited. Read-only here; edits go through `onChange`. */
  document: unknown;
  fieldKey: string;
  /**
   * Called with the COERCED value, never the raw one.
   *
   * That is the point of routing an edit through the schema: an input hands
   * back a string, and every hand-written control in both games converted it
   * separately. One of them was always going to forget.
   */
  onChange: (key: string, value: unknown) => void;
  disabled?: boolean;
}

/** One row. A panel that wants its own layout composes these. */
export function FieldControl({ schema, document, fieldKey, onChange, disabled }: FieldControlProps) {
  const field = schema.field(fieldKey);
  const commit = useCallback(
    (raw: unknown) => onChange(fieldKey, schema.coerce(fieldKey, raw)),
    [fieldKey, onChange, schema],
  );

  if (!field) return null;
  // Hidden rather than removed: the schema still knows about it, and the day
  // the document changes shape it comes back on its own.
  if (!schema.applies(field, document)) return null;

  const value = schema.read(document, field);

  switch (field.type) {
    case "boolean":
      return (
        <Toggle
          label={field.label.toUpperCase()}
          checked={Boolean(value)}
          onChange={(next: boolean) => commit(next)}
        />
      );
    case "enum":
      return (
        <Field label={field.label.toUpperCase()}>
          <select
            value={String(value ?? "")}
            disabled={disabled}
            onChange={(event) => commit(event.target.value)}
          >
            {(field.options ?? []).map((option) => (
              <option key={option} value={option}>
                {option.toUpperCase()}
              </option>
            ))}
          </select>
        </Field>
      );
    case "color":
      return (
        <Field label={field.label.toUpperCase()}>
          <input
            type="color"
            value={String(value ?? "#000000")}
            disabled={disabled}
            onChange={(event) => commit(event.target.value)}
          />
        </Field>
      );
    case "text":
      return (
        <Field label={field.label.toUpperCase()}>
          <input
            type="text"
            value={String(value ?? "")}
            maxLength={field.maxLength}
            disabled={disabled}
            onChange={(event) => commit(event.target.value)}
          />
        </Field>
      );
    case "integer":
    case "range":
    default:
      return (
        <RangeControl
          label={field.label.toUpperCase()}
          value={typeof value === "number" ? value : (field.min ?? 0)}
          min={field.min ?? 0}
          max={field.max ?? 1}
          step={field.step ?? (field.type === "integer" ? 1 : undefined)}
          unit={field.unit ?? ""}
          decimals={field.decimals}
          onChange={(next: number) => commit(next)}
        />
      );
  }
}

export interface FieldsPanelProps {
  schema: FieldSchema;
  document: unknown;
  onChange: (key: string, value: unknown) => void;
  /** Render a group heading. Omit for a flat list. */
  renderTitle?: (title: string) => React.ReactNode;
  disabled?: boolean;
}

/**
 * Every applicable group and field, in schema order.
 *
 * The plain case, for a panel with no opinion about layout — which is most of
 * them, and specifically the ones that are hand-written JSX today. A designer
 * with an opinion uses `FieldControl` directly and keeps it.
 */
export function FieldsPanel({ schema, document, onChange, renderTitle, disabled }: FieldsPanelProps) {
  return (
    <>
      {schema.visible(document).map((group) => (
        <section key={group.title} className="fields-group">
          {renderTitle ? renderTitle(group.title) : <h3>{group.title.toUpperCase()}</h3>}
          <div className="fields-rows">
            {group.fields.map((field: FieldSpec) => (
              <FieldControl
                key={field.key}
                schema={schema}
                document={document}
                fieldKey={field.key}
                onChange={onChange}
                disabled={disabled}
              />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
