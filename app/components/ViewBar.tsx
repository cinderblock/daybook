import { useId, useState } from 'react';
import { Button, Radio, RadioGroup, ToggleButton } from 'react-aria-components';
import { useFetcher } from 'react-router';

import {
  LABELS,
  type Label,
  SAVED,
  type View,
  formatView,
  labelsOf,
  parseView,
  savedAs,
  toggle,
} from '../../src/views.ts';

const NAMES: Record<Label, string> = {
  work: 'Work',
  food: 'Food',
  workouts: 'Workouts',
  sleep: 'Sleep',
  places: 'Places',
  personal: 'Personal',
};

/** What to show: a saved view in one tap, or label by label. */
export function ViewBar({ view: kept }: { view: string }) {
  const [open, setOpen] = useState(false);
  const labels = useId();
  const change = useFetcher();
  // At once, so a second tap builds on the first.
  const view = parseView(change.formData?.get('view') ?? kept);
  const shown = labelsOf(view);
  const saved = savedAs(view);
  const show = (next: View) => void change.submit({ view: formatView(next) }, { method: 'post', action: '/view' });
  return (
    <div className="views">
      <div id={labels} role="group" aria-label="Labels to show" hidden={!open}>
        {LABELS.map(l => (
          <ToggleButton key={l} className="chip" isSelected={shown.includes(l)} onChange={() => show(toggle(view, l))}>
            {NAMES[l]}
          </ToggleButton>
        ))}
      </div>
      <RadioGroup
        aria-label="View"
        className="saved"
        orientation="horizontal"
        value={saved?.name ?? null}
        onChange={name => show(SAVED.find(s => s.name === name)!.view)}
      >
        {SAVED.map(s => (
          <Radio key={s.name} value={s.name} className="chip">
            {s.name}
          </Radio>
        ))}
      </RadioGroup>
      {/* Lit when the labels make no saved view, so it's plain why something is missing. */}
      <Button
        className="chip"
        data-selected={!saved || undefined}
        aria-expanded={open}
        aria-controls={labels}
        onPress={() => setOpen(!open)}
      >
        Filter <span aria-hidden>{open ? '−' : '+'}</span>
      </Button>
    </div>
  );
}
