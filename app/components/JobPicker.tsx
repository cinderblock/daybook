import { Alert, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Input, Label, Radio, RadioGroup, SearchField } from 'react-aria-components';
import { useFetcher } from 'react-router';

import type { loader as jobsLoader } from '../routes/day.jobs.ts';

const MAX_FOUND = 8;

/** The day's jobs to tap, and a search through the rest. */
export function JobPicker({
  value,
  dayJobs,
  workDate,
  onChange,
}: {
  value: string | null;
  dayJobs: string[];
  workDate: string;
  onChange: (job: string) => void;
}) {
  const [search, setSearch] = useState('');
  const all = useFetcher<typeof jobsLoader>();
  const { load } = all;
  useEffect(() => void load(`/day/${workDate}/jobs`), [load, workDate]);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length
    ? (all.data?.jobs ?? []).filter(j => words.every(w => j.toLowerCase().includes(w))).slice(0, MAX_FOUND)
    : dayJobs;
  // The chosen job stays in view whatever is typed next.
  const shown = value && !found.includes(value) ? [value, ...found] : found;

  return (
    <>
      <RadioGroup className="field" value={value} onChange={onChange} orientation="horizontal">
        <Label>Job</Label>
        <div className="chips">
          {shown.map(j => (
            <Radio key={j} value={j} className="chip">
              <JobName job={j} />
            </Radio>
          ))}
        </div>
      </RadioGroup>
      <SearchField className="field" value={search} onChange={setSearch}>
        <Label>Find another job</Label>
        <Input />
      </SearchField>
      {words.length > 0 && all.data && !all.data.error && found.length === 0 && <Text size="sm">No job matches.</Text>}
      {all.data?.error && <Alert color="red">{all.data.error} Only this day's jobs are listed.</Alert>}
    </>
  );
}

/** "Customer:Job" with the job first, since that's what tells them apart. */
export function JobName({ job }: { job: string }) {
  const at = job.lastIndexOf(':');
  return (
    <>
      <b>{job.slice(at + 1)}</b>
      {at > 0 && <small> {job.slice(0, at).replaceAll(':', ', ')}</small>}
    </>
  );
}
