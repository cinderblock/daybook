import { Button, Group, Input, Label, NumberField, TextArea, TextField } from 'react-aria-components';

/** Hours in quarter steps. */
export function HoursField({
  value,
  min,
  onChange,
}: {
  value: number;
  min: number;
  onChange: (hours: number) => void;
}) {
  return (
    <NumberField
      className="field"
      value={value}
      minValue={min}
      maxValue={24}
      step={0.25}
      formatOptions={{ maximumFractionDigits: 2 }}
      onChange={v => onChange(Number.isNaN(v) ? min : v)}
    >
      <Label>Hours</Label>
      <Group className="stepper">
        <Button slot="decrement">−</Button>
        <Input />
        <Button slot="increment">+</Button>
      </Group>
    </NumberField>
  );
}

export function NoteField({
  value,
  max,
  rows = 3,
  onChange,
}: {
  value: string;
  max: number;
  rows?: number;
  onChange: (note: string) => void;
}) {
  return (
    <TextField className="field" value={value} maxLength={max} onChange={onChange}>
      <Label>Note</Label>
      <TextArea rows={rows} />
    </TextField>
  );
}
