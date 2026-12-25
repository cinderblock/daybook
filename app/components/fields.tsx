import { parseTime } from '@internationalized/date';
import {
  Button,
  DateInput,
  DateSegment,
  Group,
  Input,
  Label,
  NumberField,
  TextArea,
  TextField,
  TimeField,
} from 'react-aria-components';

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

/** Kilocalories, which can be left empty. */
export function CaloriesField({ value, onChange }: { value: number | null; onChange: (kcal: number | null) => void }) {
  return (
    <NumberField
      className="field"
      value={value ?? NaN}
      minValue={0}
      maxValue={10_000}
      step={1}
      onChange={v => onChange(Number.isNaN(v) ? null : v)}
    >
      <Label>Calories</Label>
      <Input />
    </NumberField>
  );
}

/** A time of day, as 24-hour "HH:MM". */
export function ClockField({
  label = 'Time',
  value,
  onChange,
}: {
  label?: string;
  value: string;
  onChange: (hhmm: string) => void;
}) {
  return (
    <TimeField
      className="field"
      value={value ? parseTime(value) : null}
      onChange={t => onChange(t ? t.toString().slice(0, 5) : '')}
    >
      <Label>{label}</Label>
      <DateInput className="clock">{segment => <DateSegment segment={segment} />}</DateInput>
    </TimeField>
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
