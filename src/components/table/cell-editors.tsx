/**
 * Built-in cell editors for DataVis NITRO inline editing. Each one reports its
 * value through `onValueChange`; the editor host owns Enter, Escape, Tab and
 * leaving the cell, so editors only need to render an input.
 */

import { useEffect, useRef, useState } from 'react';
import { Checkbox } from '@mieweb/ui/components/Checkbox';
import { Input } from '@mieweb/ui/components/Input';
import { Select } from '@mieweb/ui/components/Select';

import type { BuiltInCellEditor, CellEditorComponent, CellEditorProps } from './types';

/** The first value an editor shows: the typed key, else the cell's value as text. */
function initialText({ value, eventKey }: CellEditorProps): string {
  // An empty eventKey (Backspace/Delete) starts from an empty value.
  if (eventKey != null) return eventKey;
  return value == null ? '' : String(value);
}

/** Focus the input on mount; select its text unless typing started the edit. */
function useAutoFocus<T extends HTMLInputElement | HTMLTextAreaElement>(eventKey?: string | null) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.focus();
    if (eventKey) {
      const end = input.value.length;
      input.setSelectionRange?.(end, end);
    } else {
      input.select?.();
    }
  }, [eventKey]);
  return ref;
}

export function TextCellEditor(props: CellEditorProps) {
  const [text, setText] = useState(() => initialText(props));
  const ref = useAutoFocus<HTMLInputElement>(props.eventKey);
  return (
    <Input
      ref={ref}
      size="sm"
      aria-label={props['aria-label']}
      aria-invalid={props.error ? true : undefined}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        props.onValueChange(e.target.value);
      }}
    />
  );
}

export function NumberCellEditor(props: CellEditorProps) {
  const [text, setText] = useState(() => {
    const initial = initialText(props);
    return /^[-\d.]$/.test(initial) || props.eventKey == null ? initial : '';
  });
  const ref = useAutoFocus<HTMLInputElement>(props.eventKey);
  return (
    <Input
      ref={ref}
      size="sm"
      type="number"
      inputMode="decimal"
      aria-label={props['aria-label']}
      aria-invalid={props.error ? true : undefined}
      value={text}
      min={props.min as number | undefined}
      max={props.max as number | undefined}
      step={props.step as number | undefined}
      onChange={(e) => {
        setText(e.target.value);
        const n = e.target.valueAsNumber;
        props.onValueChange(e.target.value === '' || Number.isNaN(n) ? null : n);
      }}
    />
  );
}

export function TextareaCellEditor(props: CellEditorProps) {
  const [text, setText] = useState(() => initialText(props));
  const ref = useAutoFocus<HTMLTextAreaElement>(props.eventKey);
  return (
    // A plain textarea: the @mieweb/ui Textarea's rich mode is not needed for cell text.
    <textarea
      ref={ref}
      className="wcdv-cell-textarea block w-full min-w-[16rem] rounded-md border border-border bg-card p-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      rows={4}
      aria-label={props['aria-label']}
      aria-invalid={props.error ? true : undefined}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        props.onValueChange(e.target.value);
      }}
    />
  );
}

export interface SelectEditorOption {
  value: string;
  label: string;
}

export function SelectCellEditor(props: CellEditorProps) {
  const options = (props.options as SelectEditorOption[] | undefined) ?? [];
  const multiple = props.multiple === true;
  const allowEmpty = props.allowEmpty === true && !multiple;
  const emptyLabel = (props.emptyLabel as string | undefined) ?? '—';
  const choices = allowEmpty ? [{ value: '', label: emptyLabel }, ...options] : options;
  const triggerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    triggerRef.current?.querySelector<HTMLElement>('button, [tabindex]')?.focus();
  }, []);

  if (multiple) {
    const initial = Array.isArray(props.value) ? props.value.map(String) : [];
    return (
      <div ref={triggerRef}>
        <Select
          multiple
          size="sm"
          hideLabel
          aria-label={props['aria-label']}
          options={choices}
          defaultValue={initial}
          onValueChange={(values: string[]) => props.onValueChange(values.length ? values : null)}
        />
      </div>
    );
  }
  return (
    <div ref={triggerRef}>
      <Select
        size="sm"
        hideLabel
        searchable={choices.length > 8}
        aria-label={props['aria-label']}
        options={choices}
        defaultValue={props.value == null ? '' : String(props.value)}
        onValueChange={(value: string) => {
          props.onValueChange(value === '' ? null : value);
          // Choosing an option finishes the edit, as AG Grid's select editor does.
          props.stopEditing();
        }}
      />
    </div>
  );
}

export function CheckboxCellEditor(props: CellEditorProps) {
  const [checked, setChecked] = useState(() => props.value === true || props.value === 'true');
  const ref = useAutoFocus<HTMLInputElement>(null);
  return (
    <Checkbox
      ref={ref}
      aria-label={props['aria-label']}
      checked={checked}
      onChange={(e) => {
        setChecked(e.target.checked);
        props.onValueChange(e.target.checked);
      }}
    />
  );
}

export function DateCellEditor(props: CellEditorProps) {
  const [text, setText] = useState(() => (props.value == null ? '' : String(props.value).slice(0, 10)));
  const ref = useAutoFocus<HTMLInputElement>(null);
  return (
    <Input
      ref={ref}
      size="sm"
      type="date"
      aria-label={props['aria-label']}
      aria-invalid={props.error ? true : undefined}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        props.onValueChange(e.target.value === '' ? null : e.target.value);
      }}
    />
  );
}

const BUILT_IN_EDITORS: Record<BuiltInCellEditor, CellEditorComponent> = {
  text: TextCellEditor,
  number: NumberCellEditor,
  textarea: TextareaCellEditor,
  select: SelectCellEditor,
  checkbox: CheckboxCellEditor,
  date: DateCellEditor,
};

/** The component for a column's `editor` (a built-in kind or a component; text by default). */
export function resolveCellEditor(editor: BuiltInCellEditor | CellEditorComponent | undefined): CellEditorComponent {
  if (!editor) return TextCellEditor;
  return typeof editor === 'string' ? BUILT_IN_EDITORS[editor] : editor;
}
