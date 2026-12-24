import { Alert, Button, Drawer, Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useId, useState } from 'react';
import { Button as AriaButton, FileTrigger, Label, TextArea, TextField } from 'react-aria-components';
import { useFetcher } from 'react-router';

import type { MealItem, MealView, Usual } from '../../src/meals.ts';
import { formatTime } from '../../src/time.ts';
import type { FoodResult } from '../routes/day.food.ts';
import { shrink } from '../shrink.ts';
import { CaloriesField, ClockField } from './fields.tsx';

interface Props {
  workDate: string;
  meals: MealView[];
  usual: Usual[];
  /** Local HH:MM now, or null when this day isn't today. */
  clock: string | null;
  timezone: string;
  hasAssistant: boolean;
}

/** A meal on its way in, or being changed. */
type Draft = Pick<MealView, 'id' | 'time' | 'name' | 'items' | 'calories'>;
const kcal = (n: number) => `${n.toLocaleString('en-US')} kcal`;
const total = (items: MealItem[]) => items.reduce((sum, i) => sum + (i.calories ?? 0), 0);

export function Food({ workDate, meals, usual, clock, timezone, hasAssistant }: Props) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const quick = useFetcher<FoodResult>();
  const action = `/day/${workDate}/food`;
  const heading = useId();
  const known = meals.filter(m => m.calories !== null);

  return (
    <section className="food" aria-labelledby={heading}>
      <Title order={3} size="h5" id={heading}>
        Food{known.length > 0 && `, ${kcal(known.reduce((sum, m) => sum + m.calories!, 0))}`}
      </Title>
      <ul className="lines">
        {meals.map(m => (
          <li key={m.id}>
            <Group justify="space-between" wrap="nowrap" align="baseline">
              <span>
                <Text span c="dimmed">
                  {formatTime(m.at, timezone)}
                </Text>{' '}
                <b>{m.name}</b>
              </span>
              <span className="hours">{m.calories === null ? 'No calories yet' : kcal(m.calories)}</span>
            </Group>
            {m.items.length > 1 && <Text size="sm">{m.items.map(i => i.name).join(', ')}</Text>}
            <Button variant="subtle" size="compact-sm" ml={-8} onClick={() => setDraft(m)}>
              Edit<span className="sr-only"> {m.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      <Group gap="xs" my="sm">
        <Button
          variant="default"
          onClick={() => setDraft({ id: '', time: clock ?? '12:00', name: '', items: [], calories: null })}
        >
          Add food
        </Button>
        {usual.map(u => (
          <Button
            key={u.name}
            variant="default"
            radius="xl"
            disabled={quick.state !== 'idle'}
            onClick={() => {
              // Today it was just now. On another day the time has to be said.
              if (!clock) return setDraft({ ...u, id: '', time: '12:00' });
              const meal = JSON.stringify({ ...u, id: '', time: clock });
              void quick.submit({ intent: 'save', meal }, { method: 'post', action });
            }}
          >
            + {u.name}
          </Button>
        ))}
      </Group>
      {quick.data?.error && (
        <Alert color="red" role="alert">
          {quick.data.error}
        </Alert>
      )}
      <Drawer
        opened={draft !== null}
        onClose={() => setDraft(null)}
        position="bottom"
        size="auto"
        title={draft?.id ? 'Edit food' : 'Add food'}
        closeButtonProps={{ 'aria-label': 'Close' }}
        classNames={{ content: 'sheet' }}
      >
        {draft && <FoodForm draft={draft} action={action} hasAssistant={hasAssistant} onClose={() => setDraft(null)} />}
      </Drawer>
    </section>
  );
}

function FoodForm({
  draft,
  action,
  hasAssistant,
  onClose,
}: {
  draft: Draft;
  action: string;
  hasAssistant: boolean;
  onClose: () => void;
}) {
  // A receipt's items are what there is to estimate from.
  const listed = draft.calories === null && draft.items.length > 0;
  const [words, setWords] = useState(listed ? `${draft.name}: ${draft.items.map(i => i.name).join(', ')}` : draft.name);
  const [name, setName] = useState(draft.name);
  const [items, setItems] = useState(draft.items);
  const [calories, setCalories] = useState(draft.calories);
  const [time, setTime] = useState(draft.time);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const save = useFetcher<FoodResult>();
  const ask = useFetcher<FoodResult>();
  const estimate = ask.data?.estimate;
  const asking = ask.state !== 'idle';

  useEffect(() => {
    if (save.state === 'idle' && save.data?.error === null) onClose();
  }, [save.state, save.data, onClose]);
  useEffect(() => {
    if (!estimate || estimate.items.length === 0) return;
    setName(estimate.name);
    // From a photo alone, there were no words yet.
    setWords(w => (w.trim() ? w : estimate.name));
    setItems(estimate.items);
    setCalories(total(estimate.items));
    if (estimate.time) setTime(estimate.time);
  }, [estimate]);
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);

  async function choose(file: File | undefined) {
    if (!file) return;
    setPhotoError(null);
    try {
      const small = await shrink(file);
      setPhoto({ file: small, url: URL.createObjectURL(small) });
    } catch (error) {
      console.error(error);
      setPhotoError("That photo couldn't be read. Try another one.");
    }
  }

  function askForEstimate() {
    const form = new FormData();
    form.set('intent', 'estimate');
    form.set('words', words);
    if (photo) form.set('photo', photo.file);
    void ask.submit(form, { method: 'post', action, encType: 'multipart/form-data' });
  }

  return (
    <Stack>
      <TextField
        className="field"
        value={words}
        maxLength={1000}
        onChange={w => {
          setWords(w);
          // What was listed belongs to the old words.
          setName(w);
          setItems([]);
        }}
      >
        <Label>What was it?</Label>
        <TextArea rows={2} />
      </TextField>
      {hasAssistant && (
        <>
          {photo && <img className="photo" src={photo.url} alt="What you ate" />}
          <Group>
            {/* Opens a phone's back camera. Named types, so an iPhone hands over a JPEG and not a HEIC. */}
            <FileTrigger
              defaultCamera="environment"
              acceptedFileTypes={['image/jpeg', 'image/png', 'image/webp']}
              onSelect={files => void choose(files?.[0])}
            >
              <AriaButton className="choose">{photo ? 'Retake photo' : 'Take photo'}</AriaButton>
            </FileTrigger>
            <Button variant="default" loading={asking} disabled={!words.trim() && !photo} onClick={askForEstimate}>
              Estimate calories
            </Button>
          </Group>
          {photoError && <Alert color="red">{photoError}</Alert>}
          {!asking && ask.data?.error && (
            <Alert color="red" role="alert">
              {ask.data.error}
            </Alert>
          )}
          {!asking && estimate?.question && <Alert title={estimate.question}>Add that above and estimate again.</Alert>}
        </>
      )}
      {items.length > 0 && (
        <div>
          <b>{name}</b>
          <ul className="lines">
            {items.map((i, n) => (
              <li key={n}>
                <Group justify="space-between" wrap="nowrap">
                  <span>{i.name}</span>
                  {i.calories !== null && <span className="hours">{kcal(i.calories)}</span>}
                </Group>
              </li>
            ))}
          </ul>
        </div>
      )}
      <CaloriesField value={calories} onChange={setCalories} />
      <ClockField value={time} onChange={setTime} />
      {save.data?.error && (
        <Alert color="red" role="alert">
          {save.data.error}
        </Alert>
      )}
      <Group>
        <Button
          loading={save.state !== 'idle'}
          disabled={!name.trim()}
          onClick={() => {
            const meal = JSON.stringify({ id: draft.id, time, name: name.slice(0, 300), items, calories });
            void save.submit({ intent: 'save', meal }, { method: 'post', action });
          }}
        >
          Save
        </Button>
        {draft.id && (
          <Button
            variant="subtle"
            color="red"
            disabled={save.state !== 'idle'}
            onClick={() => save.submit({ intent: 'remove', id: draft.id }, { method: 'post', action })}
          >
            Remove
          </Button>
        )}
      </Group>
    </Stack>
  );
}
